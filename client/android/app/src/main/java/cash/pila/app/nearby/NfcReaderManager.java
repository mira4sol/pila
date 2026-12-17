package cash.pila.app.nearby;

import android.app.Activity;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.os.Handler;
import android.os.Looper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Android NFC Reader Mode controller for the Payer role.
 * Exchanges ISO-7816 APDUs directly with a receiver phone running PilaHceService.
 */
public final class NfcReaderManager implements NfcAdapter.ReaderCallback {

    public interface Listener {
        void onRequestReceived(String requestJson);
        void onReceiptReceived(String receiptJson);
        void onError(String message);
    }

    private final Activity activity;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final NfcAdapter nfcAdapter;

    private volatile String pendingAuthJson = null;
    private volatile boolean active = false;

    public NfcReaderManager(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
        this.nfcAdapter = NfcAdapter.getDefaultAdapter(activity);
    }

    public boolean isNfcAvailable() {
        return nfcAdapter != null && nfcAdapter.isEnabled();
    }

    public void startPay() {
        if (nfcAdapter == null) {
            throw new IllegalStateException("NFC hardware is not available on this device.");
        }
        if (!nfcAdapter.isEnabled()) {
            throw new IllegalStateException("Turn on NFC in Android settings first.");
        }
        pendingAuthJson = null;
        active = true;
        int flags = NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK;
        nfcAdapter.enableReaderMode(activity, this, flags, null);
    }

    public void setPendingAuth(String authJson) {
        pendingAuthJson = authJson;
        if (!active && nfcAdapter != null && nfcAdapter.isEnabled()) {
            active = true;
            int flags = NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK;
            nfcAdapter.enableReaderMode(activity, this, flags, null);
        }
    }

    public void stop() {
        active = false;
        pendingAuthJson = null;
        if (nfcAdapter != null) {
            try {
                nfcAdapter.disableReaderMode(activity);
            } catch (Exception ignored) {}
        }
    }

    @Override
    public void onTagDiscovered(Tag tag) {
        if (!active) return;
        IsoDep isoDep = IsoDep.get(tag);
        if (isoDep == null) {
            mainHandler.post(() -> listener.onError("Unsupported NFC target. Hold near a Pila Android device."));
            return;
        }
        try {
            isoDep.connect();
            isoDep.setTimeout(5000);

            byte[] selectResp = isoDep.transceive(NearbyFraming.SELECT_AID_APDU);
            if (!NearbyFraming.isSw(selectResp, (byte) 0x90, (byte) 0x00)) {
                mainHandler.post(() -> listener.onError("Receiver is not ready for NFC Nearby Pay."));
                return;
            }

            String authToSend = pendingAuthJson;
            if (authToSend == null) {
                String requestJson = readChunked(isoDep, NearbyFraming.INS_GET_REQUEST);
                mainHandler.post(() -> listener.onRequestReceived(requestJson));
            } else {
                sendAuthChunks(isoDep, authToSend);
                String receiptJson = pollReceipt(isoDep);
                pendingAuthJson = null;
                mainHandler.post(() -> listener.onReceiptReceived(receiptJson));
            }
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : "NFC connection interrupted. Hold phones steady and tap again.";
            mainHandler.post(() -> listener.onError(msg));
        } finally {
            try {
                isoDep.close();
            } catch (IOException ignored) {}
        }
    }

    private static String readChunked(IsoDep isoDep, byte ins) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int idx = 0; idx < 255; idx++) {
            byte[] apdu = new byte[] { NearbyFraming.CLA_PILA, ins, (byte) idx, 0x00, 0x00 };
            byte[] resp = isoDep.transceive(apdu);
            byte[] data = NearbyFraming.stripSw(resp);
            out.write(data, 0, data.length);
            if (NearbyFraming.isSw(resp, (byte) 0x90, (byte) 0x00)) {
                return out.toString(StandardCharsets.UTF_8);
            }
            if (!NearbyFraming.isSw(resp, (byte) 0x61, (byte) 0x00)) {
                throw new IOException("Unexpected NFC status while reading payload.");
            }
        }
        throw new IOException("NFC payload exceeded maximum chunks.");
    }

    private static void sendAuthChunks(IsoDep isoDep, String authJson) throws IOException {
        byte[] bytes = authJson.getBytes(StandardCharsets.UTF_8);
        int chunkSize = NearbyFraming.NFC_CHUNK_PAYLOAD;
        int total = Math.max(1, (bytes.length + chunkSize - 1) / chunkSize);
        for (int idx = 0; idx < total; idx++) {
            int start = idx * chunkSize;
            int end = Math.min(bytes.length, start + chunkSize);
            int len = end - start;
            byte[] apdu = new byte[5 + len];
            apdu[0] = NearbyFraming.CLA_PILA;
            apdu[1] = NearbyFraming.INS_PUT_AUTH;
            apdu[2] = (byte) idx;
            apdu[3] = (byte) total;
            apdu[4] = (byte) len;
            System.arraycopy(bytes, start, apdu, 5, len);
            byte[] resp = isoDep.transceive(apdu);
            if (!NearbyFraming.isSw(resp, (byte) 0x90, (byte) 0x00)) {
                throw new IOException("Receiver rejected NFC payment authorization.");
            }
        }
    }

    private static String pollReceipt(IsoDep isoDep) throws IOException, InterruptedException {
        long deadline = System.currentTimeMillis() + 15_000;
        while (System.currentTimeMillis() < deadline) {
            byte[] firstApdu = new byte[] { NearbyFraming.CLA_PILA, NearbyFraming.INS_GET_RECEIPT, 0x00, 0x00, 0x00 };
            byte[] resp = isoDep.transceive(firstApdu);
            if (NearbyFraming.isSw(resp, (byte) 0x63, (byte) 0x00)) {
                Thread.sleep(150);
                continue;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] firstData = NearbyFraming.stripSw(resp);
            out.write(firstData, 0, firstData.length);
            if (NearbyFraming.isSw(resp, (byte) 0x90, (byte) 0x00)) {
                return out.toString(StandardCharsets.UTF_8);
            }
            if (NearbyFraming.isSw(resp, (byte) 0x61, (byte) 0x00)) {
                for (int idx = 1; idx < 255; idx++) {
                    byte[] nextApdu = new byte[] { NearbyFraming.CLA_PILA, NearbyFraming.INS_GET_RECEIPT, (byte) idx, 0x00, 0x00 };
                    byte[] nextResp = isoDep.transceive(nextApdu);
                    byte[] data = NearbyFraming.stripSw(nextResp);
                    out.write(data, 0, data.length);
                    if (NearbyFraming.isSw(nextResp, (byte) 0x90, (byte) 0x00)) {
                        return out.toString(StandardCharsets.UTF_8);
                    }
                    if (!NearbyFraming.isSw(nextResp, (byte) 0x61, (byte) 0x00)) {
                        throw new IOException("NFC receipt interrupted.");
                    }
                }
            }
            throw new IOException("Receiver returned an error while settling.");
        }
        throw new IOException("Timed out waiting for receiver settlement. Hold phones together slightly longer.");
    }
}
