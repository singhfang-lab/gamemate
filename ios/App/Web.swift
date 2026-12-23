import SwiftUI
import WebKit

/// 整个界面就是我们网站的那一页；这里负责权限、出错重试，以及不让它跳到别的网站
final class Page: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    enum State { case loading, ready, failed }
    @Published var state = State.loading
    let home = URL(string: Bundle.main.object(forInfoDictionaryKey: "GameMateURL") as? String ?? "")
    lazy var view: WKWebView = {
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true                    // 摄像头画面留在页面里，不弹全屏
        c.mediaTypesRequiringUserActionForPlayback = []       // 她可以直接出声
        c.websiteDataStore = .default()                       // 登录状态留在手机上
        let v = WKWebView(frame: .zero, configuration: c)
        v.navigationDelegate = self
        v.uiDelegate = self
        v.isOpaque = false
        v.backgroundColor = .clear
        v.scrollView.backgroundColor = .clear
        v.scrollView.bounces = false
        v.scrollView.contentInsetAdjustmentBehavior = .never
        v.allowsLinkPreview = false
        return v
    }()

    func load() {
        guard let home else { state = .failed; return }
        state = .loading
        view.load(URLRequest(url: home, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 20))
    }

    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { state = .ready }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { failed(e) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { failed(e) }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { load() }
    private func failed(_ e: Error) { if (e as NSError).code != NSURLErrorCancelled { state = .failed } }

    /// 只在我们自己的网站里走；别的链接交给 Safari
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = a.request.url, let home else { return decisionHandler(.cancel) }
        if url.scheme == "about" || url.scheme == "blob" || (url.scheme == home.scheme && url.host == home.host && url.port == home.port) { return decisionHandler(.allow) }
        if a.navigationType == .linkActivated, ["https", "mailto"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    /// 系统已经问过一次摄像头和麦克风，页面不用再问第二遍；只给我们自己的网站
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == home?.host && f.isMainFrame ? .grant : .deny)
    }

    // 页面里的确认框
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        top()?.present(a, animated: true) ?? completionHandler()
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        top()?.present(a, animated: true) ?? completionHandler(false)
    }
    private func top() -> UIViewController? {
        var c = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        while let p = c?.presentedViewController { c = p }
        return c
    }
}

struct Web: UIViewRepresentable {
    @ObservedObject var page: Page
    func makeUIView(context: Context) -> WKWebView { page.load(); return page.view }
    func updateUIView(_ v: WKWebView, context: Context) {}
}
