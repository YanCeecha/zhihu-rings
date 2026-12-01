import { webview } from '@kit.ArkWeb';

/**
 * 线上年轮地址（CloudBase 公网入口）。
 * 12.05 提交入口开放、绑定自定义域名后，只需要改这一行。
 */
const RINGS_URL: string =
  'https://zhihu-historygo-d7f63mdw43facb96-1318035811.ap-shanghai.app.tcloudbase.com/';

interface ProgressEvent {
  readonly newProgress: number;
}

interface ErrorReceiveEvent {
  readonly request: webview.WebResourceRequest;
  readonly error: webview.WebResourceError;
}

interface HttpErrorReceiveEvent {
  readonly request: webview.WebResourceRequest;
  readonly response: webview.WebResourceResponse;
}

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();
  @State private progress: number = 0;
  @State private showProgress: boolean = true;
  @State private loadError: boolean = false;
  @State private loadUrl: string = Index.resolveLaunchUrl();

  /** 首屏 URL：启动时若带 topic 深链，直接落到同一年轮 */
  static resolveLaunchUrl(): string {
    const topic: string | undefined = AppStorage.get<string>('launchTopic');
    if (topic && topic.length > 0) {
      return `${RINGS_URL}?topic=${encodeURIComponent(topic)}`;
    }
    return RINGS_URL;
  }

  aboutToAppear(): void {
    webview.WebviewController.initializeWebEngine();
  }

  build() {
    Stack() {
      Web({ src: this.loadUrl, controller: this.controller })
        .width('100%')
        .height('100%')
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .onlineImageAccess(true)
        .zoomAccess(false)
        .fileAccess(false)
        .databaseAccess(true)
        .mediaAutoPlay(true)
        .onControllerAttached(() => {
          this.showProgress = true;
        })
        .onPageBegin(() => {
          this.loadError = false;
          this.showProgress = true;
        })
        .onProgressChange((event: ProgressEvent | undefined) => {
          if (event !== undefined) {
            this.progress = event.newProgress;
            if (event.newProgress >= 100) {
              // 延迟收起进度条，避免 100% 时闪一下
              setTimeout(() => {
                this.showProgress = false;
              }, 200);
            }
          }
        })
        .onErrorReceive((event: ErrorReceiveEvent | undefined) => {
          // 主文档加载失败才进错误页，子资源失败不影响页面
          if (event && event.request.isMainFrame()) {
            this.loadError = true;
            this.showProgress = false;
          }
        })
        .onHttpErrorReceive((event: HttpErrorReceiveEvent | undefined) => {
          if (event && event.request.isMainFrame()) {
            const code: number = event.response.getResponseCode();
            if (code >= 400) {
              this.loadError = true;
              this.showProgress = false;
            }
          }
        })

      if (this.showProgress) {
        Progress({ value: this.progress, total: 100, type: ProgressType.Linear })
          .width('100%')
          .height(3)
          .color('#E8B04B')
          .backgroundColor('rgba(232,176,75,0.18)')
          .margin({ top: 44 })
      }

      if (this.loadError) {
        Column() {
          Text('年轮暂时长不出来')
            .fontSize(22)
            .fontWeight(FontWeight.Bold)
            .fontColor('#F4EFE6')
          Text('可能是网络断了，或者服务正在长眠。稍后重试，或者把问题截图发给队伍。')
            .fontSize(15)
            .fontColor('rgba(244,239,230,0.55)')
            .margin({ top: 12, bottom: 28 })
          Button('重试')
            .width(160)
            .height(44)
            .backgroundColor('#E8B04B')
            .fontColor('#0B0C10')
            .fontSize(17)
            .onClick(() => {
              this.loadError = false;
              this.showProgress = true;
              this.controller.refresh();
            })
        }
        .width('100%')
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .backgroundColor('#0B0C10')
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#0B0C10')
  }
}
