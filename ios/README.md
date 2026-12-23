# GameMate iOS

一个原生外壳：界面就是服务器上的那一页，所以网页一更新，应用里也跟着更新。外壳负责摄像头和麦克风权限、扬声器出声、不熄屏、断网重试。

## 装到自己的手机（要一台装了 Xcode 的 Mac）
    brew install xcodegen
    cd ios && xcodegen && open GameMate.xcodeproj
1. `project.yml` 里的 `GAMEMATE_URL` 改成服务器地址（改完重新 `xcodegen`）。
2. Xcode 里点 GameMate → Signing & Capabilities → Team 选自己的 Apple ID。
3. 手机用线连上 Mac，顶部选这台手机，点 ▶。
免费 Apple ID 装的应用 7 天后要重装；付费开发者账号（每年 99 美元）可以发 TestFlight，一年有效。

## 上架前还要做的事
- 买时长必须改用苹果内购（StoreKit），现在是网页上的模拟付款。
- 隐私清单、应用截图、年龄分级（17+）。
