# 知乎年轮 · HarmonyOS 壳应用

> 知乎黑客松 S3 参赛作品「知乎年轮」的鸿蒙端壳应用：ArkWeb 加载线上年轮应用，
> 保持「Web 侧单一事实来源」，避免双端逻辑漂移。

## 定位与边界

- **线上应用负责全部业务**：年轮渲染、共识度计算、决策卡、跨时空对质都在 CloudBase 公网服务上
- **壳应用负责端侧体验**：沉浸式暗色窗口、加载进度条、断网错误页与重试、
  启动参数深链（从分享卡点进来直达同一年轮）
- 这与比赛的评审逻辑一致：评委在任何设备上打开，看到的都是同一条年轮

## 工程结构

```text
harmony/
├── AppScope/                    应用级配置（bundleName / 图标 / 名称）
├── build-profile.json5          SDK 版本与模块清单（compatibleSdkVersion 5.0.0(12)）
├── hvigorfile.ts                根构建脚本
└── entry/
    ├── build-profile.json5      模块构建配置
    ├── src/main/
    │   ├── module.json5         权限（INTERNET）、深链 skills、入口 Ability
    │   ├── ets/
    │   │   ├── entryability/EntryAbility.ets   深链 topic 解析 + 沉浸式窗口
    │   │   └── pages/Index.ets                 ArkWeb 加载线上应用 + 进度条 + 错误页
    │   └── resources/           文案、颜色、图标
```

## 构建与运行

依赖：HarmonyOS Command Line Tools（`hvigorw` / `ohpm` / SDK），无需 DevEco Studio。

```bash
# 环境变量（按实际解压路径调整）
export DEVECO_SDK_HOME=D:/DevTools/harmonyos/command-line-tools/sdk
export PATH=$PATH:/d/DevTools/harmonyos/command-line-tools/bin

cd harmony
hvigorw assembleHap --mode module -p product=default   # 出未签名 HAP
```

产物在 `entry/build/default/outputs/default/entry-default-unsigned.hap`。

真机安装（已开启开发者模式的鸿蒙设备）：

```bash
hdc install entry-default-unsigned.hap   # 需先完成调试签名
hdc shell aa start -a EntryAbility -b com.zhihurings.app \
  --ps "uri" "/?topic=考研值得吗"          # 深链直达指定年轮
```

## 12.05 提交后的两处更新点

1. **`entry/src/main/ets/pages/Index.ets` 的 `RINGS_URL`**：绑定备案域名后换成正式地址
2. **`entry/src/main/module.json5` 的 `skills.uris`**：与正式域名同步，让系统深链（链接点开直达应用）生效

## 签名说明

上架/真机调试需要在 AppGallery Connect 创建应用并生成调试证书（`.p12` + `.cer` + `.p7b`），
填入 `build-profile.json5` 的 `signingConfigs`。比赛阶段交付未签名 HAP + 源码即可，
评委在 DevEco Studio 里 Open 工程即可自行签名运行。
