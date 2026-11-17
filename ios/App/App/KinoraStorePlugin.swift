import Foundation
import Capacitor
import StoreKit

/// In-app purchases with StoreKit 2 (App Store guideline 3.1.1): Plus and Pro,
/// monthly and yearly. The web app asks for products, buys one, and sends each
/// signed transaction (JWS) to Kinora's server, which confirms it with Apple
/// and sets the plan. A transaction is finished only after the server has
/// recorded it, so a purchase can't be lost between the App Store and Kinora.
@objc(KinoraStorePlugin)
public class KinoraStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KinoraStorePlugin"
    public let jsName = "KinoraStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "products", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "entitlements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manage", returnType: CAPPluginReturnPromise),
    ]

    private var updatesTask: Task<Void, Never>?
    /// Verified transactions waiting for the server, by id, so finish() can complete them.
    private actor Pending {
        var map: [UInt64: Transaction] = [:]
        func put(_ t: Transaction) { map[t.id] = t }
        func take(_ id: UInt64) -> Transaction? { map.removeValue(forKey: id) }
    }
    private let pending = Pending()

    override public func load() {
        // Renewals, refunds, Ask to Buy approvals and purchases made on another device arrive here
        updatesTask = Task.detached { [weak self] in
            for await result in Transaction.updates {
                guard let self = self else { return }
                if let row = await self.report(result) { self.notifyListeners("transaction", data: row, retainUntilConsumed: true) }
            }
        }
    }

    deinit { updatesTask?.cancel() }

    /// A transaction for the web app (its JWS, for the server, plus a few fields for the UI), kept until finish().
    private func report(_ result: VerificationResult<Transaction>) async -> [String: Any]? {
        if case .verified(let t) = result { await pending.put(t) }
        return row(result)
    }

    private func row(_ result: VerificationResult<Transaction>) -> [String: Any]? {
        switch result {
        case .verified(let t):
            var r: [String: Any] = [
                "jws": result.jwsRepresentation,
                "id": String(t.id),
                "originalId": String(t.originalID),
                "productId": t.productID,
                "verified": true,
            ]
            if let e = t.expirationDate { r["expires"] = e.timeIntervalSince1970 * 1000 }
            if t.revocationDate != nil { r["revoked"] = true }
            return r
        case .unverified(let t, _):
            // StoreKit couldn't verify it on the device: report it, but the server decides (it asks Apple)
            return ["jws": result.jwsRepresentation, "id": String(t.id), "originalId": String(t.originalID), "productId": t.productID, "verified": false]
        }
    }

    private func formatPeriod(_ p: Product.SubscriptionPeriod?) -> String? {
        guard let p = p else { return nil }
        switch p.unit {
        case .day: return p.value == 7 ? "week" : "\(p.value) days"
        case .week: return p.value == 1 ? "week" : "\(p.value) weeks"
        case .month: return p.value == 1 ? "month" : "\(p.value) months"
        case .year: return p.value == 1 ? "year" : "\(p.value) years"
        @unknown default: return nil
        }
    }

    @objc func products(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        Task {
            do {
                let list = try await Product.products(for: ids)
                var out: [[String: Any]] = []
                for p in list {
                    var r: [String: Any] = ["id": p.id, "title": p.displayName, "description": p.description, "displayPrice": p.displayPrice, "price": NSDecimalNumber(decimal: p.price).doubleValue]
                    if let s = p.subscription {
                        r["period"] = formatPeriod(s.subscriptionPeriod)
                        if let intro = s.introductoryOffer, intro.paymentMode == .freeTrial {
                            r["trial"] = formatPeriod(intro.period)
                            // Only people who haven't used an intro offer in this group get it
                            r["trialEligible"] = await s.isEligibleForIntroOffer
                        }
                    }
                    out.append(r)
                }
                call.resolve(["products": out])
            } catch {
                call.reject("The App Store didn't answer: \(error.localizedDescription)")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else { return call.reject("No product.") }
        let token = call.getString("accountToken").flatMap(UUID.init(uuidString:))
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else { return call.reject("That plan isn't in the App Store yet.") }
                var options: Set<Product.PurchaseOption> = []
                // Ties the purchase to the Kinora account, so the server can match it
                if let token = token { options.insert(.appAccountToken(token)) }
                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    guard let r = await self.report(verification) else { return call.reject("The purchase couldn't be read.") }
                    call.resolve(["status": "purchased", "transaction": r])
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                case .pending:
                    call.resolve(["status": "pending"]) // Ask to Buy or a payment check: it arrives later as an update
                @unknown default:
                    call.resolve(["status": "unknown"])
                }
            } catch {
                call.reject("The purchase didn't go through: \(error.localizedDescription)")
            }
        }
    }

    /// The subscriptions this Apple ID has now (current entitlements).
    @objc func entitlements(_ call: CAPPluginCall) {
        Task {
            var out: [[String: Any]] = []
            for await result in Transaction.currentEntitlements {
                if let r = await self.report(result) { out.append(r) }
            }
            call.resolve(["transactions": out])
        }
    }

    /// Restore purchases: sync with the App Store (may ask for the Apple ID password), then report what's owned.
    @objc func restore(_ call: CAPPluginCall) {
        Task {
            do { try await AppStore.sync() } catch {
                return call.reject("Couldn't reach the App Store: \(error.localizedDescription)")
            }
            var out: [[String: Any]] = []
            for await result in Transaction.currentEntitlements {
                if let r = await self.report(result) { out.append(r) }
            }
            call.resolve(["transactions": out])
        }
    }

    /// Called once the server has recorded a transaction.
    @objc func finish(_ call: CAPPluginCall) {
        guard let s = call.getString("id"), let id = UInt64(s) else { return call.reject("No transaction.") }
        Task {
            if let t = await pending.take(id) { await t.finish(); return call.resolve(["finished": true]) }
            // Not seen in this session: look it up among unfinished transactions
            for await result in Transaction.unfinished {
                if case .verified(let t) = result, t.id == id { await t.finish(); return call.resolve(["finished": true]) }
            }
            call.resolve(["finished": false])
        }
    }

    /// Apple's own subscription management sheet (change plan, cancel).
    @objc func manage(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = self.bridge?.viewController?.view.window?.windowScene else { return call.reject("No window.") }
            do { try await AppStore.showManageSubscriptions(in: scene); call.resolve() } catch {
                call.reject("Couldn't open subscriptions: \(error.localizedDescription)")
            }
        }
    }
}
