import Flutter
import UIKit
import CryptoKit
import Security

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    guard let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "PosCRMClock") else { return }
    let channel = FlutterMethodChannel(name: "vn.poscrm.phuc_vu/clock", binaryMessenger: registrar.messenger())
    channel.setMethodCallHandler { call, result in
      do {
        switch call.method {
        case "publicKey":
          result(FlutterStandardTypedData(bytes: try ClockDevice.key().publicKey.derRepresentation))
        case "sign":
          guard let data = call.arguments as? FlutterStandardTypedData else { throw ClockDevice.Error.invalid }
          let signature = try ClockDevice.key().signature(for: data.data)
          result(FlutterStandardTypedData(bytes: signature.derRepresentation))
        default:
          result(FlutterMethodNotImplemented)
        }
      } catch {
        result(FlutterError(code: "device", message: "Không dùng được khóa thiết bị.", details: nil))
      }
    }
  }
}

private enum ClockDevice {
  enum Error: Swift.Error { case invalid }

  // Chỉ lưu tham chiếu khóa Secure Enclave trên thiết bị hiện tại.
  static func key() throws -> SecureEnclave.P256.Signing.PrivateKey {
    guard SecureEnclave.isAvailable else { throw Error.invalid }
    let query: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: "vn.poscrm.phuc_vu.clock",
      kSecAttrAccount: "attendance.v1"
    ]
    var lookup = query
    lookup[kSecReturnData] = true
    var item: CFTypeRef?
    let status = SecItemCopyMatching(lookup as CFDictionary, &item)
    if status == errSecSuccess, let stored = item as? Data {
      return try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: stored)
    }
    guard status == errSecItemNotFound else { throw Error.invalid }
    let key = try SecureEnclave.P256.Signing.PrivateKey()
    var record = query
    record[kSecValueData] = key.dataRepresentation
    record[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    guard SecItemAdd(record as CFDictionary, nil) == errSecSuccess else { throw Error.invalid }
    return key
  }
}
