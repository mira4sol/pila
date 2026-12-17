package cash.pila.app.nearby;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Shared BLE GATT UUIDs, NFC ISO-7816 APDU constants, and 4-byte chunk framing
 * matching client/src/lib/nearby/protocol.ts byte-for-byte.
 */
public final class NearbyFraming {

    public static final UUID BLE_SERVICE_UUID = UUID.fromString("f050494c-4101-4000-8000-00805f9b34fb");
    public static final UUID BLE_CHAR_TX_UUID = UUID.fromString("f050494c-4102-4000-8000-00805f9b34fb");
    public static final UUID BLE_CHAR_RX_UUID = UUID.fromString("f050494c-4103-4000-8000-00805f9b34fb");
    public static final UUID CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    public static final String HELLO_JSON = "{\"v\":1,\"t\":\"hello\"}";

    // ISO-7816 SELECT AID for F050494C4101 ("F0" + "PILA" + "01")
    public static final byte[] SELECT_AID_APDU = new byte[] {
        (byte) 0x00, (byte) 0xA4, (byte) 0x04, (byte) 0x00, (byte) 0x06,
        (byte) 0xF0, (byte) 0x50, (byte) 0x49, (byte) 0x4C, (byte) 0x41, (byte) 0x01,
        (byte) 0x00
    };

    public static final byte CLA_PILA = (byte) 0x80;
    public static final byte INS_GET_REQUEST = (byte) 0x01;
    public static final byte INS_PUT_AUTH = (byte) 0x02;
    public static final byte INS_GET_RECEIPT = (byte) 0x03;

    public static final byte[] SW_OK = new byte[] { (byte) 0x90, (byte) 0x00 };
    public static final byte[] SW_MORE = new byte[] { (byte) 0x61, (byte) 0x00 };
    public static final byte[] SW_PENDING = new byte[] { (byte) 0x63, (byte) 0x00 };
    public static final byte[] SW_ERR = new byte[] { (byte) 0x6F, (byte) 0x00 };

    public static final int DEFAULT_BLE_PAYLOAD = 16;
    public static final int NFC_CHUNK_PAYLOAD = 200;

    private static int nextMsgId = 1;

    private NearbyFraming() {}

    public static synchronized List<byte[]> encodeFrames(String message, int maxPayloadBytes) {
        byte[] bytes = message.getBytes(StandardCharsets.UTF_8);
        int chunkSize = Math.max(8, Math.min(maxPayloadBytes, 240));
        int total = Math.max(1, (bytes.length + chunkSize - 1) / chunkSize);
        if (total > 255) {
            throw new IllegalArgumentException("Nearby message exceeds max frame count");
        }
        int msgId = nextMsgId;
        nextMsgId = (nextMsgId % 254) + 1;

        List<byte[]> frames = new ArrayList<>(total);
        for (int seq = 0; seq < total; seq++) {
            int start = seq * chunkSize;
            int end = Math.min(bytes.length, start + chunkSize);
            int len = end - start;
            byte[] frame = new byte[4 + len];
            frame[0] = (byte) (msgId & 0xFF);
            frame[1] = (byte) (seq & 0xFF);
            frame[2] = (byte) (total & 0xFF);
            frame[3] = 0;
            System.arraycopy(bytes, start, frame, 4, len);
            frames.add(frame);
        }
        return frames;
    }

    public static boolean isSw(byte[] response, byte sw1, byte sw2) {
        return response != null
            && response.length >= 2
            && response[response.length - 2] == sw1
            && response[response.length - 1] == sw2;
    }

    public static byte[] stripSw(byte[] response) {
        if (response == null || response.length < 2) return new byte[0];
        return Arrays.copyOf(response, response.length - 2);
    }

    public static byte[] appendSw(byte[] data, byte[] sw) {
        byte[] out = new byte[data.length + sw.length];
        System.arraycopy(data, 0, out, 0, data.length);
        System.arraycopy(sw, 0, out, data.length, sw.length);
        return out;
    }

    public static final class FrameAssembler {
        private int activeMsgId = -1;
        private int total = 0;
        private final Map<Integer, byte[]> chunks = new HashMap<>();

        public synchronized void reset() {
            activeMsgId = -1;
            total = 0;
            chunks.clear();
        }

        public synchronized String push(byte[] frame) {
            if (frame == null || frame.length < 4) return null;
            int msgId = frame[0] & 0xFF;
            int seq = frame[1] & 0xFF;
            int count = frame[2] & 0xFF;
            if (count == 0 || seq >= count) return null;

            if (activeMsgId != msgId) {
                activeMsgId = msgId;
                total = count;
                chunks.clear();
            } else if (total != count) {
                reset();
                return null;
            }

            chunks.put(seq, Arrays.copyOfRange(frame, 4, frame.length));
            if (chunks.size() < total) return null;

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            for (int i = 0; i < total; i++) {
                byte[] part = chunks.get(i);
                if (part == null) return null;
                out.write(part, 0, part.length);
            }
            reset();
            return out.toString(StandardCharsets.UTF_8);
        }
    }
}
