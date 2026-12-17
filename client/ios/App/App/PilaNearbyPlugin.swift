import Foundation
import Capacitor
import CoreBluetooth
import CoreNFC

// MARK: - Protocol Constants & 4-Byte Chunk Framing

private enum PilaNearbyProtocol {
    static let serviceUUID = CBUUID(string: "f050494c-4101-4000-8000-00805f9b34fb")
    static let charTxUUID = CBUUID(string: "f050494c-4102-4000-8000-00805f9b34fb")
    static let charRxUUID = CBUUID(string: "f050494c-4103-4000-8000-00805f9b34fb")
    static let helloJson = "{\"v\":1,\"t\":\"hello\"}"
    static let defaultBlePayload = 16
    static let nfcChunkPayload = 200
    static let claPila: UInt8 = 0x80
    static let insGetRequest: UInt8 = 0x01
    static let insPutAuth: UInt8 = 0x02
    static let insGetReceipt: UInt8 = 0x03

    private static var nextMsgId: UInt8 = 1
    private static let lock = NSLock()

    static func encodeFrames(_ message: String, maxPayload: Int = defaultBlePayload) -> [Data] {
        let bytes = Data(message.utf8)
        let chunkSize = max(8, min(maxPayload, 240))
        let total = max(1, (bytes.count + chunkSize - 1) / chunkSize)
        guard total <= 255 else { return [] }

        lock.lock()
        let msgId = nextMsgId
        nextMsgId = msgId >= 254 ? 1 : (msgId + 1)
        lock.unlock()

        var frames: [Data] = []
        frames.reserveCapacity(total)
        for seq in 0..<total {
            let start = seq * chunkSize
            let end = min(bytes.count, start + chunkSize)
            var frame = Data(capacity: 4 + (end - start))
            frame.append(msgId)
            frame.append(UInt8(seq))
            frame.append(UInt8(total))
            frame.append(0)
            frame.append(bytes.subdata(in: start..<end))
            frames.append(frame)
        }
        return frames
    }
}

private final class FrameAssembler {
    private var activeMsgId: UInt8?
    private var total = 0
    private var chunks: [Int: Data] = [:]

    func reset() {
        activeMsgId = nil
        total = 0
        chunks.removeAll()
    }

    func push(_ frame: Data) -> String? {
        guard frame.count >= 4 else { return nil }
        let msgId = frame[0]
        let seq = Int(frame[1])
        let count = Int(frame[2])
        guard count > 0, seq < count else { return nil }

        if activeMsgId != msgId {
            activeMsgId = msgId
            total = count
            chunks.removeAll()
        } else if total != count {
            reset()
            return nil
        }

        chunks[seq] = frame.subdata(in: 4..<frame.count)
        guard chunks.count == total else { return nil }

        var merged = Data()
        for i in 0..<total {
            guard let part = chunks[i] else { return nil }
            merged.append(part)
        }
        reset()
        return String(data: merged, encoding: .utf8)
    }
}

// MARK: - CoreBluetooth Manager (Peripheral Receiver + Central Payer)

private final class BleNearbyManager: NSObject,
    CBPeripheralManagerDelegate,
    CBCentralManagerDelegate,
    CBPeripheralDelegate
{
    var onDeviceFound: ((String, String, Int) -> Void)?
    var onRequestReceived: ((String) -> Void)?
    var onAuthReceived: ((String) -> Void)?
    var onReceiptReceived: ((String) -> Void)?
    var onDisconnected: (() -> Void)?

    // Peripheral (Receiver)
    private var peripheralManager: CBPeripheralManager?
    private var txChar: CBMutableCharacteristic?
    private var activeRequestJson: String?
    private var advertiseLocalName: String = "Pila"
    private var pendingStartAdvertise = false
    private var serverAssembler = FrameAssembler()
    private var notifyQueue: [Data] = []
    private weak var subscribedCentral: CBCentral?

    // Central (Payer)
    private var centralManager: CBCentralManager?
    private var pendingStartScan = false
    private var discovered: [UUID: CBPeripheral] = [:]
    private var connectedPeripheral: CBPeripheral?
    private var clientRxChar: CBCharacteristic?
    private var clientAssembler = FrameAssembler()
    private var writeQueue: [Data] = []
    private var writeInFlight = false
    private var awaitingReceipt = false

    // MARK: Peripheral API

    func startAdvertising(requestJson: String, localName: String) {
        stopAdvertising()
        activeRequestJson = requestJson
        advertiseLocalName = localName
        pendingStartAdvertise = true
        serverAssembler.reset()
        notifyQueue.removeAll()
        if peripheralManager == nil {
            peripheralManager = CBPeripheralManager(delegate: self, queue: nil)
        } else if peripheralManager?.state == .poweredOn {
            publishServiceAndAdvertise()
        }
    }

    func sendReceipt(_ receiptJson: String) {
        enqueueServerMessage(receiptJson)
    }

    func stopAdvertising() {
        pendingStartAdvertise = false
        activeRequestJson = nil
        subscribedCentral = nil
        notifyQueue.removeAll()
        serverAssembler.reset()
        peripheralManager?.stopAdvertising()
        peripheralManager?.removeAllServices()
    }

    private func publishServiceAndAdvertise() {
        guard let pm = peripheralManager, pm.state == .poweredOn, pendingStartAdvertise else { return }
        pendingStartAdvertise = false
        pm.removeAllServices()

        let tx = CBMutableCharacteristic(
            type: PilaNearbyProtocol.charTxUUID,
            properties: [.notify, .indicate],
            value: nil,
            permissions: [.readable]
        )
        let rx = CBMutableCharacteristic(
            type: PilaNearbyProtocol.charRxUUID,
            properties: [.write, .writeWithoutResponse],
            value: nil,
            permissions: [.writeable]
        )
        let service = CBMutableService(type: PilaNearbyProtocol.serviceUUID, primary: true)
        service.characteristics = [tx, rx]
        txChar = tx
        pm.add(service)
        pm.startAdvertising([
            CBAdvertisementDataServiceUUIDsKey: [PilaNearbyProtocol.serviceUUID],
            CBAdvertisementDataLocalNameKey: advertiseLocalName
        ])
    }

    private func enqueueServerMessage(_ message: String) {
        let frames = PilaNearbyProtocol.encodeFrames(message)
        notifyQueue.append(contentsOf: frames)
        drainNotifyQueue()
    }

    private func drainNotifyQueue() {
        guard let pm = peripheralManager, let tx = txChar else { return }
        let centrals = subscribedCentral.map { [$0] }
        while !notifyQueue.isEmpty {
            let next = notifyQueue[0]
            if pm.updateValue(next, for: tx, onSubscribedCentrals: centrals) {
                notifyQueue.removeFirst()
            } else {
                break
            }
        }
    }

    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        if peripheral.state == .poweredOn && pendingStartAdvertise {
            publishServiceAndAdvertise()
        }
    }

    func peripheralManager(
        _ peripheral: CBPeripheralManager,
        central: CBCentral,
        didSubscribeTo characteristic: CBCharacteristic
    ) {
        subscribedCentral = central
    }

    func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) {
        drainNotifyQueue()
    }

    func peripheralManager(
        _ peripheral: CBPeripheralManager,
        didReceiveWrite requests: [CBATTRequest]
    ) {
        for req in requests {
            if req.characteristic.uuid == PilaNearbyProtocol.charRxUUID, let value = req.value {
                if let msg = serverAssembler.push(value) {
                    if msg.contains("\"t\":\"hello\""), let reqJson = activeRequestJson {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
                            self?.enqueueServerMessage(reqJson)
                        }
                    } else if msg.contains("\"t\":\"auth\"") {
                        DispatchQueue.main.async { [weak self] in
                            self?.onAuthReceived?(msg)
                        }
                    }
                }
            }
            peripheral.respond(to: req, withResult: .success)
        }
    }

    // MARK: Central API

    func startScan() {
        stopScan()
        discovered.removeAll()
        pendingStartScan = true
        if centralManager == nil {
            centralManager = CBCentralManager(delegate: self, queue: nil)
        } else if centralManager?.state == .poweredOn {
            beginCentralScan()
        }
    }

    func stopScan() {
        pendingStartScan = false
        centralManager?.stopScan()
    }

    func connect(deviceId: String) -> Bool {
        stopScan()
        disconnect()
        guard let uuid = UUID(uuidString: deviceId),
              let peripheral = discovered[uuid],
              let cm = centralManager else { return false }
        awaitingReceipt = false
        clientAssembler.reset()
        writeQueue.removeAll()
        writeInFlight = false
        connectedPeripheral = peripheral
        peripheral.delegate = self
        cm.connect(peripheral, options: nil)
        return true
    }

    func sendAuth(_ authJson: String) -> Bool {
        guard connectedPeripheral != nil, clientRxChar != nil else { return false }
        awaitingReceipt = true
        enqueueClientMessage(authJson)
        return true
    }

    func disconnect() {
        writeQueue.removeAll()
        writeInFlight = false
        clientRxChar = nil
        clientAssembler.reset()
        if let p = connectedPeripheral {
            centralManager?.cancelPeripheralConnection(p)
            connectedPeripheral = nil
        }
    }

    private func beginCentralScan() {
        guard let cm = centralManager, cm.state == .poweredOn, pendingStartScan else { return }
        pendingStartScan = false
        cm.scanForPeripherals(
            withServices: [PilaNearbyProtocol.serviceUUID],
            options: [CBCentralManagerScanOptionAllowDuplicatesKey: false]
        )
    }

    private func enqueueClientMessage(_ message: String) {
        let frames = PilaNearbyProtocol.encodeFrames(message)
        writeQueue.append(contentsOf: frames)
        drainWriteQueue()
    }

    private func drainWriteQueue() {
        guard !writeInFlight,
              let peripheral = connectedPeripheral,
              let rx = clientRxChar,
              !writeQueue.isEmpty else { return }
        writeInFlight = true
        let next = writeQueue.removeFirst()
        peripheral.writeValue(next, for: rx, type: .withResponse)
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        if central.state == .poweredOn && pendingStartScan {
            beginCentralScan()
        }
    }

    func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        discovered[peripheral.identifier] = peripheral
        let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String)
            ?? peripheral.name
            ?? "Pila receiver"
        DispatchQueue.main.async { [weak self] in
            self?.onDeviceFound?(peripheral.identifier.uuidString, name, RSSI.intValue)
        }
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        peripheral.discoverServices([PilaNearbyProtocol.serviceUUID])
    }

    func centralManager(
        _ central: CBCentralManager,
        didDisconnectPeripheral peripheral: CBPeripheral,
        error: Error?
    ) {
        DispatchQueue.main.async { [weak self] in
            self?.onDisconnected?()
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard error == nil,
              let service = peripheral.services?.first(where: { $0.uuid == PilaNearbyProtocol.serviceUUID })
        else {
            DispatchQueue.main.async { [weak self] in self?.onDisconnected?() }
            return
        }
        peripheral.discoverCharacteristics(
            [PilaNearbyProtocol.charTxUUID, PilaNearbyProtocol.charRxUUID],
            for: service
        )
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didDiscoverCharacteristicsFor service: CBService,
        error: Error?
    ) {
        guard error == nil, let chars = service.characteristics else {
            DispatchQueue.main.async { [weak self] in self?.onDisconnected?() }
            return
        }
        var tx: CBCharacteristic?
        for c in chars {
            if c.uuid == PilaNearbyProtocol.charTxUUID { tx = c }
            if c.uuid == PilaNearbyProtocol.charRxUUID { clientRxChar = c }
        }
        guard let txChar = tx, clientRxChar != nil else {
            DispatchQueue.main.async { [weak self] in self?.onDisconnected?() }
            return
        }
        peripheral.setNotifyValue(true, for: txChar)
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didUpdateNotificationStateFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        if error == nil && characteristic.isNotifying {
            enqueueClientMessage(PilaNearbyProtocol.helloJson)
        }
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didWriteValueFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        writeInFlight = false
        drainWriteQueue()
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didUpdateValueFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        guard error == nil,
              characteristic.uuid == PilaNearbyProtocol.charTxUUID,
              let value = characteristic.value,
              let message = clientAssembler.push(value) else { return }
        if awaitingReceipt || message.contains("\"t\":\"rcpt\"") {
            DispatchQueue.main.async { [weak self] in self?.onReceiptReceived?(message) }
        } else {
            DispatchQueue.main.async { [weak self] in self?.onRequestReceived?(message) }
        }
    }
}

// MARK: - CoreNFC ISO-7816 Reader (iOS Payer -> Android HCE Receiver)

private final class NfcNearbyReader: NSObject, NFCTagReaderSessionDelegate {
    var onRequestReceived: ((String) -> Void)?
    var onReceiptReceived: ((String) -> Void)?
    var onError: ((String) -> Void)?

    private var session: NFCTagReaderSession?
    private var pendingAuthJson: String?

    var isSupported: Bool {
        NFCTagReaderSession.readingAvailable
    }

    func startReadRequest() {
        pendingAuthJson = nil
        beginSession(alert: "Hold your iPhone near the receiver’s Android phone.")
    }

    func startSendAuth(_ authJson: String) {
        pendingAuthJson = authJson
        beginSession(alert: "Hold phones together to confirm payment.")
    }

    func stop() {
        pendingAuthJson = nil
        session?.invalidate()
        session = nil
    }

    private func beginSession(alert: String) {
        guard NFCTagReaderSession.readingAvailable else {
            onError?("NFC is not available on this device.")
            return
        }
        session?.invalidate()
        let reader = NFCTagReaderSession(pollingOption: .iso14443, delegate: self)
        reader?.alertMessage = alert
        reader?.begin()
        session = reader
    }

    func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
        let nsErr = error as NSError
        // Ignore user cancellation (code 200) and normal single-read completion (code 204).
        if nsErr.code == 200 || nsErr.code == 204 { return }
        DispatchQueue.main.async { [weak self] in
            self?.onError?(error.localizedDescription)
        }
    }

    func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        guard let first = tags.first, case let .iso7816(tag) = first else {
            session.invalidate(errorMessage: "Hold near a Pila Android device.")
            return
        }
        session.connect(to: first) { [weak self] err in
            guard let self else { return }
            if let err {
                session.invalidate(errorMessage: err.localizedDescription)
                return
            }
            Task {
                do {
                    if let authJson = self.pendingAuthJson {
                        try await self.sendAuthChunks(tag: tag, authJson: authJson)
                        session.alertMessage = "Waiting for confirmation…"
                        let receiptJson = try await self.pollReceipt(tag: tag)
                        self.pendingAuthJson = nil
                        session.alertMessage = "Payment complete"
                        session.invalidate()
                        DispatchQueue.main.async { self.onReceiptReceived?(receiptJson) }
                    } else {
                        let reqJson = try await self.readChunked(tag: tag, ins: PilaNearbyProtocol.insGetRequest)
                        session.alertMessage = "Invoice received"
                        session.invalidate()
                        DispatchQueue.main.async { self.onRequestReceived?(reqJson) }
                    }
                } catch {
                    session.invalidate(errorMessage: error.localizedDescription)
                    DispatchQueue.main.async { self.onError?(error.localizedDescription) }
                }
            }
        }
    }

    private func sendApdu(
        tag: NFCISO7816Tag,
        ins: UInt8,
        p1: UInt8,
        p2: UInt8,
        data: Data = Data()
    ) async throws -> (Data, UInt8, UInt8) {
        let apdu = NFCISO7816APDU(
            instructionClass: PilaNearbyProtocol.claPila,
            instructionCode: ins,
            p1Parameter: p1,
            p2Parameter: p2,
            data: data,
            expectedResponseLength: 256
        )
        return try await tag.sendCommand(apdu: apdu)
    }

    private func readChunked(tag: NFCISO7816Tag, ins: UInt8) async throws -> String {
        var out = Data()
        for idx in 0..<255 {
            let (data, sw1, sw2) = try await sendApdu(tag: tag, ins: ins, p1: UInt8(idx), p2: 0)
            out.append(data)
            if sw1 == 0x90 && sw2 == 0x00 {
                guard let text = String(data: out, encoding: .utf8) else {
                    throw NSError(domain: "PilaNearby", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid UTF-8 NFC payload"])
                }
                return text
            }
            if !(sw1 == 0x61 && sw2 == 0x00) {
                throw NSError(domain: "PilaNearby", code: 2, userInfo: [NSLocalizedDescriptionKey: "NFC read failed"])
            }
        }
        throw NSError(domain: "PilaNearby", code: 3, userInfo: [NSLocalizedDescriptionKey: "NFC payload too large"])
    }

    private func sendAuthChunks(tag: NFCISO7816Tag, authJson: String) async throws {
        let bytes = Data(authJson.utf8)
        let chunkSize = PilaNearbyProtocol.nfcChunkPayload
        let total = max(1, (bytes.count + chunkSize - 1) / chunkSize)
        for idx in 0..<total {
            let start = idx * chunkSize
            let end = min(bytes.count, start + chunkSize)
            let slice = bytes.subdata(in: start..<end)
            let (_, sw1, sw2) = try await sendApdu(
                tag: tag,
                ins: PilaNearbyProtocol.insPutAuth,
                p1: UInt8(idx),
                p2: UInt8(total),
                data: slice
            )
            if !(sw1 == 0x90 && sw2 == 0x00) {
                throw NSError(domain: "PilaNearby", code: 4, userInfo: [NSLocalizedDescriptionKey: "Receiver rejected NFC authorization"])
            }
        }
    }

    private func pollReceipt(tag: NFCISO7816Tag) async throws -> String {
        let deadline = Date().addingTimeInterval(15)
        while Date() < deadline {
            let (firstData, sw1, sw2) = try await sendApdu(tag: tag, ins: PilaNearbyProtocol.insGetReceipt, p1: 0, p2: 0)
            if sw1 == 0x63 && sw2 == 0x00 {
                try await Task.sleep(nanoseconds: 150_000_000)
                continue
            }
            var out = Data(firstData)
            if sw1 == 0x90 && sw2 == 0x00 {
                return String(data: out, encoding: .utf8) ?? ""
            }
            if sw1 == 0x61 && sw2 == 0x00 {
                for idx in 1..<255 {
                    let (chunk, cSw1, cSw2) = try await sendApdu(
                        tag: tag,
                        ins: PilaNearbyProtocol.insGetReceipt,
                        p1: UInt8(idx),
                        p2: 0
                    )
                    out.append(chunk)
                    if cSw1 == 0x90 && cSw2 == 0x00 {
                        return String(data: out, encoding: .utf8) ?? ""
                    }
                    if !(cSw1 == 0x61 && cSw2 == 0x00) {
                        throw NSError(domain: "PilaNearby", code: 5, userInfo: [NSLocalizedDescriptionKey: "NFC receipt interrupted"])
                    }
                }
            }
            throw NSError(domain: "PilaNearby", code: 6, userInfo: [NSLocalizedDescriptionKey: "Receiver could not settle payment"])
        }
        throw NSError(domain: "PilaNearby", code: 7, userInfo: [NSLocalizedDescriptionKey: "Timed out waiting for settlement"])
    }
}

// MARK: - Capacitor Plugin Bridge

@objc(PilaNearbyPlugin)
public final class PilaNearbyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PilaNearbyPlugin"
    public let jsName = "PilaNearby"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startBleAdvertising", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopBleAdvertising", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendBleReceipt", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startBleScan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopBleScan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connectBleDevice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendBleAuth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disconnectBle", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startNfcReceive", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setNfcReceipt", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopNfcReceive", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startNfcPay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendNfcAuth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopNfcPay", returnType: CAPPluginReturnPromise)
    ]

    private let ble = BleNearbyManager()
    private let nfc = NfcNearbyReader()

    public override func load() {
        ble.onDeviceFound = { [weak self] id, name, rssi in
            self?.notifyListeners("bleDeviceFound", data: ["deviceId": id, "name": name, "rssi": rssi])
        }
        ble.onRequestReceived = { [weak self] json in
            self?.notifyListeners("bleRequestReceived", data: ["requestJson": json])
        }
        ble.onAuthReceived = { [weak self] json in
            self?.notifyListeners("bleAuthReceived", data: ["authJson": json])
        }
        ble.onReceiptReceived = { [weak self] json in
            self?.notifyListeners("bleReceiptReceived", data: ["receiptJson": json])
        }
        ble.onDisconnected = { [weak self] in
            self?.notifyListeners("bleDisconnected", data: [:])
        }

        nfc.onRequestReceived = { [weak self] json in
            self?.notifyListeners("nfcRequestReceived", data: ["requestJson": json])
        }
        nfc.onReceiptReceived = { [weak self] json in
            self?.notifyListeners("nfcReceiptReceived", data: ["receiptJson": json])
        }
        nfc.onError = { [weak self] msg in
            self?.notifyListeners("nfcError", data: ["message": msg])
        }
    }

    @objc func getCapabilities(_ call: CAPPluginCall) {
        call.resolve([
            "bleCentral": true,
            "blePeripheral": true,
            "nfcReader": nfc.isSupported,
            "nfcHce": false
        ])
    }

    @objc func startBleAdvertising(_ call: CAPPluginCall) {
        guard let requestJson = call.getString("requestJson"), !requestJson.isEmpty else {
            call.reject("Missing requestJson")
            return
        }
        let localName = call.getString("localName") ?? "Pila"
        ble.startAdvertising(requestJson: requestJson, localName: localName)
        call.resolve()
    }

    @objc func stopBleAdvertising(_ call: CAPPluginCall) {
        ble.stopAdvertising()
        call.resolve()
    }

    @objc func sendBleReceipt(_ call: CAPPluginCall) {
        guard let receiptJson = call.getString("receiptJson") else {
            call.reject("Missing receiptJson")
            return
        }
        ble.sendReceipt(receiptJson)
        call.resolve()
    }

    @objc func startBleScan(_ call: CAPPluginCall) {
        ble.startScan()
        call.resolve()
    }

    @objc func stopBleScan(_ call: CAPPluginCall) {
        ble.stopScan()
        call.resolve()
    }

    @objc func connectBleDevice(_ call: CAPPluginCall) {
        guard let deviceId = call.getString("deviceId"), !deviceId.isEmpty else {
            call.reject("Missing deviceId")
            return
        }
        if ble.connect(deviceId: deviceId) {
            call.resolve()
        } else {
            call.reject("Selected Bluetooth device is no longer available.")
        }
    }

    @objc func sendBleAuth(_ call: CAPPluginCall) {
        guard let authJson = call.getString("authJson"), !authJson.isEmpty else {
            call.reject("Missing authJson")
            return
        }
        if ble.sendAuth(authJson) {
            call.resolve()
        } else {
            call.reject("Bluetooth connection is no longer active.")
        }
    }

    @objc func disconnectBle(_ call: CAPPluginCall) {
        ble.disconnect()
        call.resolve()
    }

    @objc func startNfcReceive(_ call: CAPPluginCall) {
        call.reject("iOS does not support NFC Host Card Emulation. Use Bluetooth to receive nearby on iPhone.")
    }

    @objc func setNfcReceipt(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func stopNfcReceive(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func startNfcPay(_ call: CAPPluginCall) {
        nfc.startReadRequest()
        call.resolve()
    }

    @objc func sendNfcAuth(_ call: CAPPluginCall) {
        guard let authJson = call.getString("authJson"), !authJson.isEmpty else {
            call.reject("Missing authJson")
            return
        }
        nfc.startSendAuth(authJson)
        call.resolve()
    }

    @objc func stopNfcPay(_ call: CAPPluginCall) {
        nfc.stop()
        call.resolve()
    }
}
