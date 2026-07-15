## ADDED Requirements

### Requirement: 从合法时间窗口切割片段
系统 SHALL 根据 Highlight 与目标时长计算不越过源视频边界的 Clip 时间窗口，并 SHALL 保存源时间码映射。

#### Scenario: 高光靠近视频开头或结尾
- **WHEN** 以高光中心计算的目标窗口会越过源视频边界
- **THEN** 系统平移或缩短窗口以保持合法范围并记录实际时长

#### Scenario: 多个窗口完全重复
- **WHEN** 不同高光产生相同输入、时间范围和渲染配置
- **THEN** 系统复用同一 Clip Asset 而不重复切割

### Requirement: 确定性适配竖屏画布
系统 SHALL 将源画面合成为 1080 x 1920 的 9:16 画布。V1 默认策略 SHALL 为模糊背景填充并完整居中原始画面，运行配置 MUST 保存实际布局策略。

#### Scenario: 合成横屏游戏录屏
- **WHEN** 横屏 Clip 进入竖屏合成
- **THEN** 系统保留完整主要画面并使用同源模糊背景填充剩余区域
- **THEN** 字幕和关键文字位于配置化安全区内

#### Scenario: 合成竖屏源视频
- **WHEN** 源 Clip 已为竖屏
- **THEN** 系统按比例缩放或安全裁切以填充画布且不产生拉伸变形

### Requirement: 合成旁白、原声和字幕
系统 SHALL 按配置混合配音与源音频、执行响度控制并将 ASS 字幕烧录到成片。

#### Scenario: 合成带原声和配音的片段
- **WHEN** Clip、Voice 和 ASS Asset 均有效
- **THEN** 系统按配置降低原声音量、混入配音并保持峰值不过载
- **THEN** 成片字幕与最终音频时间轴一致

#### Scenario: 源视频没有音轨
- **WHEN** Clip 无源音轨但存在配音
- **THEN** 系统仅使用配音生成有效 AAC 音轨并继续合成

### Requirement: 输出标准 MP4
系统 SHALL 输出 1080 x 1920、H.264、AAC、yuv420p 且启用 faststart 的 MP4，并 SHALL 记录编码参数和 FFmpeg 版本。

#### Scenario: FFprobe 验证导出格式
- **WHEN** FFmpeg 报告合成成功
- **THEN** 系统使用 FFprobe 验证视频编码、音频编码、尺寸、像素格式、时长和流数量
- **THEN** 所有要求满足后才创建候选 Export

### Requirement: 自动质检导出产物
系统 SHALL 检查文件可解码性、时长、音视频流、异常黑帧、异常静音和字幕时间范围，并 MUST 阻止不合格产物下载。

#### Scenario: 导出文件缺少音轨
- **WHEN** 质检未检测到预期 AAC 音轨
- **THEN** Export 标记为失败且不签发下载 URL
- **THEN** 用户可单独重跑合成阶段

#### Scenario: 导出通过全部质检
- **WHEN** 所有机器可判定的质检项通过
- **THEN** Export 标记为可下载并保存完整质检摘要

### Requirement: 使用短期签名 URL 下载
系统 SHALL 仅为通过质检且属于目标 Project 的 Asset 签发短期下载 URL。

#### Scenario: 下载合格成片
- **WHEN** 用户请求已通过质检的 MP4、PNG、SRT 或 ASS Asset
- **THEN** API 返回短期签名 URL 且日志不包含完整 URL

#### Scenario: 请求未完成或不属于项目的 Asset
- **WHEN** 下载目标未通过质检、已过期或不属于请求 Project
- **THEN** 系统拒绝签发 URL 并返回稳定错误码

