import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';

const DOMAIN: string = 'Index';
const TAG: string = 'ZhihuRings';

/**
 * 知乎年轮 · HarmonyOS 壳应用入口。
 *
 * 壳应用的职责只有三件事：
 * 1. 全屏加载线上年轮应用（单一事实来源在 Web 侧，避免双端逻辑漂移）
 * 2. 解析启动参数里的 topic 深链（从「想法」分享卡点进来直达同一年轮）
 * 3. 沉浸式深色窗口，与页面暗色主题一致
 */
export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    const topic: string | undefined = this.extractTopic(want);
    if (topic && topic.length > 0) {
      AppStorage.setOrCreate('launchTopic', topic);
      hilog.info(0x0000, TAG, 'launch with topic: %{public}s', topic);
    }
    hilog.info(0x0000, DOMAIN, '%{public}s', 'EntryAbility onCreate');
  }

  /**
   * 从启动参数中提取 topic。
   * 兼容两种来源：应用内深链（parameters.uri 形如 /?topic=xxx）与
   * 技能 skills uri 匹配后的 viewData 动作。
   */
  private extractTopic(want: Want): string | undefined {
    // 深链（scheme/host 命中 skills.uris）进来时 URI 在 want.uri；
    // 应用内跳转有些场景会把 uri 放进 parameters，两处都兜住
    const uri = (want.uri ?? want.parameters?.uri) as string | undefined;
    if (uri && uri.indexOf('topic=') >= 0) {
      return this.queryValue(uri, 'topic');
    }
    const direct = want.parameters?.topic as string | undefined;
    return direct && direct.length > 0 ? direct : undefined;
  }

  private queryValue(raw: string, key: string): string | undefined {
    const queryStart: number = raw.indexOf('?');
    if (queryStart < 0) {
      return undefined;
    }
    const query: string = raw.slice(queryStart + 1);
    const pairs: string[] = query.split('&');
    for (const pair of pairs) {
      const eq: number = pair.indexOf('=');
      if (eq <= 0) {
        continue;
      }
      const name: string = pair.slice(0, eq);
      if (name === key) {
        return decodeURIComponent(pair.slice(eq + 1));
      }
    }
    return undefined;
  }

  onDestroy(): void {
    hilog.info(0x0000, DOMAIN, '%{public}s', 'EntryAbility onDestroy');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(0x0000, DOMAIN, 'loadContent failed: %{public}s', JSON.stringify(err));
        return;
      }
      // 沉浸式：窗口铺满屏幕，状态栏融入页面暗色底
      windowStage.getMainWindow((windowErr, win) => {
        if (windowErr.code) {
          return;
        }
        win.setWindowLayoutFullScreen(true).then(() => {
          hilog.info(0x0000, DOMAIN, '%{public}s', 'fullscreen layout applied');
        }).catch(() => {
          // 沉浸式失败不影响功能，页面本身可滚动
        });
      });
    });
  }

  onWindowStageDestroy(): void {
    hilog.info(0x0000, DOMAIN, '%{public}s', 'EntryAbility onWindowStageDestroy');
  }

  onForeground(): void {
    hilog.info(0x0000, DOMAIN, '%{public}s', 'EntryAbility onForeground');
  }

  onBackground(): void {
    hilog.info(0x0000, DOMAIN, '%{public}s', 'EntryAbility onBackground');
  }
}
