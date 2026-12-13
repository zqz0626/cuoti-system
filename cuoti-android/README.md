# 错题系统 Android 客户端

这是一个轻量 WebView 客户端，不是离线题库。它连接：

- 同一 Wi-Fi 下的电脑服务，例如 `http://10.27.194.227:8788`；
- 或者部署好的云服务器 HTTPS 地址。

首次启动会要求填写服务器地址，右上角菜单可以随时修改。

## 功能

- 打开完整错题系统网页；
- 登录、学生、错题、画像、录入、组卷、历史；
- 手机录入可选择题图，图片走 Android 文件选择器；
- PDF 导出会保存到手机的 `下载/错题系统` 目录；
- 支持返回键、刷新、服务器地址设置。

当前版本：`1.1.0`。

## 构建

需要 JDK 17 + Android SDK（platform 35、build-tools 35）+ `apksigner`。

```powershell
.\build.ps1 -JdkHome "C:\path\to\jdk" -AndroidHome "C:\path\to\sdk"
```

生成：

```text
build\cuoti-android.apk
```

这是 debug 签名 APK，适合直接安装测试；上架应用商店需要单独生成 release keystore。
