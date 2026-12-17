package cash.pila.app.nearby;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * Handles both BLE Peripheral (Receiver GATT Server + Advertising) and BLE Central
 * (Payer Scanner + GATT Client) using Pila's 4-byte framed chunk protocol.
 */
@SuppressLint("MissingPermission")
public final class BleManager {

    public interface Listener {
        void onDeviceFound(String deviceId, String name, int rssi);
        void onRequestReceived(String requestJson);
        void onAuthReceived(String authJson);
        void onReceiptReceived(String receiptJson);
        void onDisconnected();
    }

    private final Context context;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final BluetoothManager bluetoothManager;

    // Peripheral (Receiver) state
    private BluetoothGattServer gattServer;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothGattCharacteristic serverTxChar;
    private BluetoothDevice connectedPayer;
    private String activeRequestJson;
    private final NearbyFraming.FrameAssembler serverAssembler = new NearbyFraming.FrameAssembler();
    private final Queue<byte[]> notifyQueue = new ConcurrentLinkedQueue<>();
    private volatile boolean notifyInFlight = false;

    // Central (Payer) state
    private BluetoothLeScanner scanner;
    private final Map<String, BluetoothDevice> discoveredDevices = new ConcurrentHashMap<>();
    private BluetoothGatt clientGatt;
    private BluetoothGattCharacteristic clientRxChar;
    private final NearbyFraming.FrameAssembler clientAssembler = new NearbyFraming.FrameAssembler();
    private final Queue<byte[]> writeQueue = new ConcurrentLinkedQueue<>();
    private volatile boolean writeInFlight = false;
    private volatile boolean awaitingReceipt = false;

    public BleManager(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
        this.bluetoothManager = (BluetoothManager) this.context.getSystemService(Context.BLUETOOTH_SERVICE);
    }

    public boolean isBleCentralSupported() {
        BluetoothAdapter adapter = getAdapter();
        return adapter != null && adapter.isEnabled();
    }

    public boolean isBlePeripheralSupported() {
        BluetoothAdapter adapter = getAdapter();
        return adapter != null && adapter.isEnabled() && adapter.isMultipleAdvertisementSupported();
    }

    private BluetoothAdapter getAdapter() {
        return bluetoothManager != null ? bluetoothManager.getAdapter() : null;
    }

    /* ======================== PERIPHERAL (RECEIVER) ======================== */

    public void startAdvertising(String requestJson, String localName) {
        stopAdvertising();
        BluetoothAdapter adapter = getAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            throw new IllegalStateException("Bluetooth is turned off.");
        }
        advertiser = adapter.getBluetoothLeAdvertiser();
        if (advertiser == null) {
            throw new IllegalStateException("Bluetooth advertising is not supported on this device.");
        }

        activeRequestJson = requestJson;
        serverAssembler.reset();
        notifyQueue.clear();
        notifyInFlight = false;
        connectedPayer = null;

        if (localName != null && !localName.isEmpty()) {
            try {
                adapter.setName(localName);
            } catch (SecurityException ignored) {
                // Non-fatal: advertising works with default adapter name.
            }
        }

        gattServer = bluetoothManager.openGattServer(context, gattServerCallback);
        if (gattServer == null) {
            throw new IllegalStateException("Could not open Bluetooth GATT server.");
        }

        BluetoothGattService service = new BluetoothGattService(
            NearbyFraming.BLE_SERVICE_UUID,
            BluetoothGattService.SERVICE_TYPE_PRIMARY
        );

        serverTxChar = new BluetoothGattCharacteristic(
            NearbyFraming.BLE_CHAR_TX_UUID,
            BluetoothGattCharacteristic.PROPERTY_NOTIFY | BluetoothGattCharacteristic.PROPERTY_INDICATE,
            BluetoothGattCharacteristic.PERMISSION_READ
        );
        BluetoothGattDescriptor cccd = new BluetoothGattDescriptor(
            NearbyFraming.CCCD_UUID,
            BluetoothGattDescriptor.PERMISSION_READ | BluetoothGattDescriptor.PERMISSION_WRITE
        );
        serverTxChar.addDescriptor(cccd);

        BluetoothGattCharacteristic rxChar = new BluetoothGattCharacteristic(
            NearbyFraming.BLE_CHAR_RX_UUID,
            BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE,
            BluetoothGattCharacteristic.PERMISSION_WRITE
        );

        service.addCharacteristic(serverTxChar);
        service.addCharacteristic(rxChar);
        gattServer.addService(service);

        AdvertiseSettings settings = new AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
            .setConnectable(true)
            .build();

        AdvertiseData data = new AdvertiseData.Builder()
            .setIncludeDeviceName(false)
            .addServiceUuid(new ParcelUuid(NearbyFraming.BLE_SERVICE_UUID))
            .build();

        AdvertiseData scanResponse = new AdvertiseData.Builder()
            .setIncludeDeviceName(true)
            .build();

        advertiser.startAdvertising(settings, data, scanResponse, advertiseCallback);
    }

    public void sendReceiptToPayer(String receiptJson) {
        enqueueServerMessage(receiptJson);
    }

    public void stopAdvertising() {
        activeRequestJson = null;
        connectedPayer = null;
        notifyQueue.clear();
        notifyInFlight = false;
        serverAssembler.reset();
        if (advertiser != null) {
            try {
                advertiser.stopAdvertising(advertiseCallback);
            } catch (Exception ignored) {}
            advertiser = null;
        }
        if (gattServer != null) {
            try {
                gattServer.close();
            } catch (Exception ignored) {}
            gattServer = null;
        }
    }

    private void enqueueServerMessage(String message) {
        if (gattServer == null || serverTxChar == null || connectedPayer == null || message == null) return;
        List<byte[]> frames = NearbyFraming.encodeFrames(message, NearbyFraming.DEFAULT_BLE_PAYLOAD);
        notifyQueue.addAll(frames);
        drainNotifyQueue();
    }

    private void drainNotifyQueue() {
        if (notifyInFlight || gattServer == null || serverTxChar == null || connectedPayer == null) return;
        byte[] frame = notifyQueue.poll();
        if (frame == null) return;
        notifyInFlight = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            gattServer.notifyCharacteristicChanged(connectedPayer, serverTxChar, false, frame);
        } else {
            serverTxChar.setValue(frame);
            gattServer.notifyCharacteristicChanged(connectedPayer, serverTxChar, false);
        }
    }

    private final AdvertiseCallback advertiseCallback = new AdvertiseCallback() {
        @Override
        public void onStartFailure(int errorCode) {
            // Failure surfaced if payer never connects; safe no-op here.
        }
    };

    private final BluetoothGattServerCallback gattServerCallback = new BluetoothGattServerCallback() {
        @Override
        public void onConnectionStateChange(BluetoothDevice device, int status, int newState) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                connectedPayer = device;
                serverAssembler.reset();
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                if (connectedPayer != null && connectedPayer.getAddress().equals(device.getAddress())) {
                    connectedPayer = null;
                    notifyQueue.clear();
                    notifyInFlight = false;
                }
            }
        }

        @Override
        public void onDescriptorWriteRequest(
            BluetoothDevice device,
            int requestId,
            BluetoothGattDescriptor descriptor,
            boolean preparedWrite,
            boolean responseNeeded,
            int offset,
            byte[] value
        ) {
            if (responseNeeded && gattServer != null) {
                gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, value);
            }
        }

        @Override
        public void onCharacteristicWriteRequest(
            BluetoothDevice device,
            int requestId,
            BluetoothGattCharacteristic characteristic,
            boolean preparedWrite,
            boolean responseNeeded,
            int offset,
            byte[] value
        ) {
            if (responseNeeded && gattServer != null) {
                gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, null);
            }
            if (!NearbyFraming.BLE_CHAR_RX_UUID.equals(characteristic.getUuid())) return;
            connectedPayer = device;
            String message = serverAssembler.push(value);
            if (message == null) return;
            if (message.contains("\"t\":\"hello\"")) {
                mainHandler.postDelayed(() -> enqueueServerMessage(activeRequestJson), 60);
            } else if (message.contains("\"t\":\"auth\"")) {
                mainHandler.post(() -> listener.onAuthReceived(message));
            }
        }

        @Override
        public void onNotificationSent(BluetoothDevice device, int status) {
            notifyInFlight = false;
            mainHandler.post(BleManager.this::drainNotifyQueue);
        }
    };

    /* ======================== CENTRAL (PAYER) ======================== */

    public void startScan() {
        stopScan();
        BluetoothAdapter adapter = getAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            throw new IllegalStateException("Bluetooth is turned off.");
        }
        scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            throw new IllegalStateException("Bluetooth scanner is unavailable.");
        }
        discoveredDevices.clear();
        ScanFilter filter = new ScanFilter.Builder()
            .setServiceUuid(new ParcelUuid(NearbyFraming.BLE_SERVICE_UUID))
            .build();
        ScanSettings settings = new ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build();
        scanner.startScan(Collections.singletonList(filter), settings, scanCallback);
    }

    public void stopScan() {
        if (scanner != null) {
            try {
                scanner.stopScan(scanCallback);
            } catch (Exception ignored) {}
            scanner = null;
        }
    }

    public void connect(String deviceId) {
        stopScan();
        disconnect();
        BluetoothDevice device = discoveredDevices.get(deviceId);
        if (device == null) {
            BluetoothAdapter adapter = getAdapter();
            if (adapter != null) {
                device = adapter.getRemoteDevice(deviceId);
            }
        }
        if (device == null) {
            throw new IllegalStateException("Selected Bluetooth device is no longer available.");
        }
        awaitingReceipt = false;
        clientAssembler.reset();
        writeQueue.clear();
        writeInFlight = false;
        clientGatt = device.connectGatt(context, false, gattClientCallback, BluetoothDevice.TRANSPORT_LE);
    }

    public void sendAuth(String authJson) {
        if (clientGatt == null || clientRxChar == null) {
            throw new IllegalStateException("Bluetooth connection is no longer active.");
        }
        awaitingReceipt = true;
        enqueueClientMessage(authJson);
    }

    public void disconnect() {
        writeQueue.clear();
        writeInFlight = false;
        clientRxChar = null;
        clientAssembler.reset();
        if (clientGatt != null) {
            try {
                clientGatt.disconnect();
                clientGatt.close();
            } catch (Exception ignored) {}
            clientGatt = null;
        }
    }

    private void enqueueClientMessage(String message) {
        List<byte[]> frames = NearbyFraming.encodeFrames(message, NearbyFraming.DEFAULT_BLE_PAYLOAD);
        writeQueue.addAll(frames);
        drainWriteQueue();
    }

    private void drainWriteQueue() {
        if (writeInFlight || clientGatt == null || clientRxChar == null) return;
        byte[] frame = writeQueue.poll();
        if (frame == null) return;
        writeInFlight = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            clientGatt.writeCharacteristic(clientRxChar, frame, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
        } else {
            clientRxChar.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
            clientRxChar.setValue(frame);
            clientGatt.writeCharacteristic(clientRxChar);
        }
    }

    private final ScanCallback scanCallback = new ScanCallback() {
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            BluetoothDevice device = result.getDevice();
            if (device == null) return;
            String id = device.getAddress();
            discoveredDevices.put(id, device);
            String name = device.getName();
            if (name == null && result.getScanRecord() != null) {
                name = result.getScanRecord().getDeviceName();
            }
            String finalName = name != null && !name.isEmpty() ? name : "Pila receiver";
            mainHandler.post(() -> listener.onDeviceFound(id, finalName, result.getRssi()));
        }
    };

    private final BluetoothGattCallback gattClientCallback = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                gatt.discoverServices();
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                mainHandler.post(listener::onDisconnected);
            }
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                mainHandler.post(listener::onDisconnected);
                return;
            }
            BluetoothGattService service = gatt.getService(NearbyFraming.BLE_SERVICE_UUID);
            if (service == null) {
                mainHandler.post(listener::onDisconnected);
                return;
            }
            BluetoothGattCharacteristic txChar = service.getCharacteristic(NearbyFraming.BLE_CHAR_TX_UUID);
            clientRxChar = service.getCharacteristic(NearbyFraming.BLE_CHAR_RX_UUID);
            if (txChar == null || clientRxChar == null) {
                mainHandler.post(listener::onDisconnected);
                return;
            }
            gatt.setCharacteristicNotification(txChar, true);
            BluetoothGattDescriptor cccd = txChar.getDescriptor(NearbyFraming.CCCD_UUID);
            if (cccd != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                } else {
                    cccd.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    gatt.writeDescriptor(cccd);
                }
            } else {
                enqueueClientMessage(NearbyFraming.HELLO_JSON);
            }
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS) {
                enqueueClientMessage(NearbyFraming.HELLO_JSON);
            }
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, int status) {
            writeInFlight = false;
            mainHandler.post(BleManager.this::drainWriteQueue);
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, byte[] value) {
            handleIncomingTxBytes(characteristic, value);
        }

        @Deprecated
        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                handleIncomingTxBytes(characteristic, characteristic.getValue());
            }
        }

        private void handleIncomingTxBytes(BluetoothGattCharacteristic characteristic, byte[] value) {
            if (!NearbyFraming.BLE_CHAR_TX_UUID.equals(characteristic.getUuid())) return;
            String message = clientAssembler.push(value);
            if (message == null) return;
            if (awaitingReceipt || message.contains("\"t\":\"rcpt\"")) {
                mainHandler.post(() -> listener.onReceiptReceived(message));
            } else {
                mainHandler.post(() -> listener.onRequestReceived(message));
            }
        }
    };
}
