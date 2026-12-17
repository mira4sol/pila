package cash.pila.app.nearby;

import android.nfc.cardemulation.HostApduService;
import android.os.Bundle;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/**
 * Android Host Card Emulation (HCE) service for the Receiver role.
 * Serves NearbyPaymentRequest chunks over ISO-7816 APDUs (AID F050494C4101),
 * receives NearbyPaymentAuth chunks from the tapped payer phone, and returns
 * NearbyPaymentReceipt once settled on the backend.
 */
public final class PilaHceService extends HostApduService {

    public interface AuthCallback {
        void onAuthReceived(String authJson);
    }

    private static final Object LOCK = new Object();
    private static volatile byte[] activeRequestBytes = null;
    private static volatile byte[] activeReceiptBytes = null;
    private static volatile AuthCallback authCallback = null;

    private final Map<Integer, byte[]> incomingAuthChunks = new HashMap<>();

    public static void startSession(String requestJson, AuthCallback callback) {
        synchronized (LOCK) {
            activeRequestBytes = requestJson.getBytes(StandardCharsets.UTF_8);
            activeReceiptBytes = null;
            authCallback = callback;
        }
    }

    public static void setReceipt(String receiptJson) {
        synchronized (LOCK) {
            activeReceiptBytes = receiptJson.getBytes(StandardCharsets.UTF_8);
        }
    }

    public static void stopSession() {
        synchronized (LOCK) {
            activeRequestBytes = null;
            activeReceiptBytes = null;
            authCallback = null;
        }
    }

    @Override
    public byte[] processCommandApdu(byte[] commandApdu, Bundle extras) {
        if (commandApdu == null || commandApdu.length < 4) {
            return NearbyFraming.SW_ERR;
        }

        // SELECT AID (00 A4 04 00 ...)
        if (
            commandApdu[0] == (byte) 0x00 &&
            commandApdu[1] == (byte) 0xA4 &&
            commandApdu[2] == (byte) 0x04 &&
            commandApdu[3] == (byte) 0x00
        ) {
            incomingAuthChunks.clear();
            return activeRequestBytes != null ? NearbyFraming.SW_OK : NearbyFraming.SW_ERR;
        }

        if (commandApdu[0] != NearbyFraming.CLA_PILA) {
            return NearbyFraming.SW_ERR;
        }

        byte ins = commandApdu[1];
        int p1 = commandApdu[2] & 0xFF;
        int p2 = commandApdu[3] & 0xFF;

        if (ins == NearbyFraming.INS_GET_REQUEST) {
            byte[] payload = activeRequestBytes;
            if (payload == null) return NearbyFraming.SW_ERR;
            return sliceResponse(payload, p1);
        }

        if (ins == NearbyFraming.INS_PUT_AUTH) {
            if (commandApdu.length < 5) return NearbyFraming.SW_ERR;
            int lc = commandApdu[4] & 0xFF;
            if (commandApdu.length < 5 + lc) return NearbyFraming.SW_ERR;
            byte[] chunk = Arrays.copyOfRange(commandApdu, 5, 5 + lc);
            incomingAuthChunks.put(p1, chunk);
            int total = p2;
            if (total > 0 && incomingAuthChunks.size() >= total) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                for (int i = 0; i < total; i++) {
                    byte[] part = incomingAuthChunks.get(i);
                    if (part == null) return NearbyFraming.SW_ERR;
                    out.write(part, 0, part.length);
                }
                incomingAuthChunks.clear();
                String authJson = out.toString(StandardCharsets.UTF_8);
                AuthCallback cb = authCallback;
                if (cb != null) {
                    cb.onAuthReceived(authJson);
                }
            }
            return NearbyFraming.SW_OK;
        }

        if (ins == NearbyFraming.INS_GET_RECEIPT) {
            byte[] payload = activeReceiptBytes;
            if (payload == null) {
                // Settlement still in flight on the receiver's network connection.
                return NearbyFraming.SW_PENDING;
            }
            return sliceResponse(payload, p1);
        }

        return NearbyFraming.SW_ERR;
    }

    @Override
    public void onDeactivated(int reason) {
        incomingAuthChunks.clear();
    }

    private static byte[] sliceResponse(byte[] payload, int chunkIndex) {
        int chunkSize = NearbyFraming.NFC_CHUNK_PAYLOAD;
        int start = chunkIndex * chunkSize;
        if (start >= payload.length) {
            return NearbyFraming.SW_OK;
        }
        int end = Math.min(payload.length, start + chunkSize);
        byte[] slice = Arrays.copyOfRange(payload, start, end);
        boolean hasMore = end < payload.length;
        return NearbyFraming.appendSw(slice, hasMore ? NearbyFraming.SW_MORE : NearbyFraming.SW_OK);
    }
}
