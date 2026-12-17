package cash.pila.app.nearby;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "PilaNearby",
    permissions = {
        @Permission(
            alias = "bluetooth",
            strings = {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_ADVERTISE
            }
        ),
        @Permission(
            alias = "bluetoothLegacy",
            strings = { Manifest.permission.ACCESS_FINE_LOCATION }
        )
    }
)
public final class PilaNearbyPlugin extends Plugin {

    private BleManager bleManager;
    private NfcReaderManager nfcReader;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        bleManager = new BleManager(getContext(), new BleManager.Listener() {
            @Override
            public void onDeviceFound(String deviceId, String name, int rssi) {
                JSObject payload = new JSObject();
                payload.put("deviceId", deviceId);
                payload.put("name", name);
                payload.put("rssi", rssi);
                notifyListeners("bleDeviceFound", payload);
            }

            @Override
            public void onRequestReceived(String requestJson) {
                JSObject payload = new JSObject();
                payload.put("requestJson", requestJson);
                notifyListeners("bleRequestReceived", payload);
            }

            @Override
            public void onAuthReceived(String authJson) {
                JSObject payload = new JSObject();
                payload.put("authJson", authJson);
                notifyListeners("bleAuthReceived", payload);
            }

            @Override
            public void onReceiptReceived(String receiptJson) {
                JSObject payload = new JSObject();
                payload.put("receiptJson", receiptJson);
                notifyListeners("bleReceiptReceived", payload);
            }

            @Override
            public void onDisconnected() {
                notifyListeners("bleDisconnected", new JSObject());
            }
        });

        nfcReader = new NfcReaderManager(getActivity(), new NfcReaderManager.Listener() {
            @Override
            public void onRequestReceived(String requestJson) {
                JSObject payload = new JSObject();
                payload.put("requestJson", requestJson);
                notifyListeners("nfcRequestReceived", payload);
            }

            @Override
            public void onReceiptReceived(String receiptJson) {
                JSObject payload = new JSObject();
                payload.put("receiptJson", receiptJson);
                notifyListeners("nfcReceiptReceived", payload);
            }

            @Override
            public void onError(String message) {
                JSObject payload = new JSObject();
                payload.put("message", message);
                notifyListeners("nfcError", payload);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (bleManager != null) {
            bleManager.stopScan();
            bleManager.disconnect();
            bleManager.stopAdvertising();
        }
        if (nfcReader != null) {
            nfcReader.stop();
        }
        PilaHceService.stopSession();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        boolean hasBle = pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
        boolean hasNfc = pm.hasSystemFeature(PackageManager.FEATURE_NFC);
        boolean hasHce = pm.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION);

        JSObject res = new JSObject();
        res.put("bleCentral", hasBle);
        res.put("blePeripheral", hasBle);
        res.put("nfcReader", hasNfc);
        res.put("nfcHce", hasNfc && hasHce);
        call.resolve(res);
    }

    private String blePermissionAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "bluetooth" : "bluetoothLegacy";
    }

    private boolean hasBlePermission() {
        return getPermissionState(blePermissionAlias()) == PermissionState.GRANTED;
    }

    /* ======================== BLE PERIPHERAL ======================== */

    @PluginMethod
    public void startBleAdvertising(PluginCall call) {
        if (!hasBlePermission()) {
            requestPermissionForAlias(blePermissionAlias(), call, "handleBleAdvertisePerm");
            return;
        }
        runStartBleAdvertising(call);
    }

    @PermissionCallback
    private void handleBleAdvertisePerm(PluginCall call) {
        if (!hasBlePermission()) {
            call.reject("Bluetooth permission is required to broadcast nearby.");
            return;
        }
        runStartBleAdvertising(call);
    }

    private void runStartBleAdvertising(PluginCall call) {
        String requestJson = call.getString("requestJson");
        String localName = call.getString("localName", "Pila");
        if (requestJson == null || requestJson.isEmpty()) {
            call.reject("Missing requestJson");
            return;
        }
        try {
            bleManager.startAdvertising(requestJson, localName);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void stopBleAdvertising(PluginCall call) {
        bleManager.stopAdvertising();
        call.resolve();
    }

    @PluginMethod
    public void sendBleReceipt(PluginCall call) {
        String receiptJson = call.getString("receiptJson");
        if (receiptJson == null) {
            call.reject("Missing receiptJson");
            return;
        }
        bleManager.sendReceiptToPayer(receiptJson);
        call.resolve();
    }

    /* ======================== BLE CENTRAL ======================== */

    @PluginMethod
    public void startBleScan(PluginCall call) {
        if (!hasBlePermission()) {
            requestPermissionForAlias(blePermissionAlias(), call, "handleBleScanPerm");
            return;
        }
        runStartBleScan(call);
    }

    @PermissionCallback
    private void handleBleScanPerm(PluginCall call) {
        if (!hasBlePermission()) {
            call.reject("Bluetooth permission is required to scan for nearby Pila devices.");
            return;
        }
        runStartBleScan(call);
    }

    private void runStartBleScan(PluginCall call) {
        try {
            bleManager.startScan();
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void stopBleScan(PluginCall call) {
        bleManager.stopScan();
        call.resolve();
    }

    @PluginMethod
    public void connectBleDevice(PluginCall call) {
        String deviceId = call.getString("deviceId");
        if (deviceId == null || deviceId.isEmpty()) {
            call.reject("Missing deviceId");
            return;
        }
        try {
            bleManager.connect(deviceId);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void sendBleAuth(PluginCall call) {
        String authJson = call.getString("authJson");
        if (authJson == null || authJson.isEmpty()) {
            call.reject("Missing authJson");
            return;
        }
        try {
            bleManager.sendAuth(authJson);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void disconnectBle(PluginCall call) {
        bleManager.disconnect();
        call.resolve();
    }

    /* ======================== NFC HCE (RECEIVER) ======================== */

    @PluginMethod
    public void startNfcReceive(PluginCall call) {
        String requestJson = call.getString("requestJson");
        if (requestJson == null || requestJson.isEmpty()) {
            call.reject("Missing requestJson");
            return;
        }
        PilaHceService.startSession(requestJson, authJson -> mainHandler.post(() -> {
            JSObject payload = new JSObject();
            payload.put("authJson", authJson);
            notifyListeners("nfcAuthReceived", payload);
        }));
        call.resolve();
    }

    @PluginMethod
    public void setNfcReceipt(PluginCall call) {
        String receiptJson = call.getString("receiptJson");
        if (receiptJson == null) {
            call.reject("Missing receiptJson");
            return;
        }
        PilaHceService.setReceipt(receiptJson);
        call.resolve();
    }

    @PluginMethod
    public void stopNfcReceive(PluginCall call) {
        PilaHceService.stopSession();
        call.resolve();
    }

    /* ======================== NFC READER (PAYER) ======================== */

    @PluginMethod
    public void startNfcPay(PluginCall call) {
        try {
            nfcReader.startPay();
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void sendNfcAuth(PluginCall call) {
        String authJson = call.getString("authJson");
        if (authJson == null || authJson.isEmpty()) {
            call.reject("Missing authJson");
            return;
        }
        try {
            nfcReader.setPendingAuth(authJson);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void stopNfcPay(PluginCall call) {
        nfcReader.stop();
        call.resolve();
    }
}
