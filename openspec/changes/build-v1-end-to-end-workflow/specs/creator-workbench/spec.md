## ADDED Requirements

### Requirement: 提供完整创作工作台路由
Web 应用 SHALL 提供 Dashboard、Upload、Task List、Task Detail、Export、Prompt Templates 和 Settings 页面，并 SHALL 允许用户沿单一导航路径完成上传到下载。

#### Scenario: 首次进入空项目
- **WHEN** 当前没有任何 Project 且用户进入 Dashboard
- **THEN** 页面展示真实空状态和唯一明确的上传视频主操作
- **THEN** 页面不展示伪造统计、营销 Hero 或不存在的成果数据

### Requirement: 提供可恢复上传界面
Upload 页面 SHALL 展示服务端返回的格式、大小和时长限制，并 SHALL 展示真实字节进度、速度、剩余时间、取消和失败恢复。

Upload 页面 SHALL 在创建 Project 前收集版本化 PromotionBrief，包括 H5 游戏名称、目标人群和目标平台，并 SHALL 明确玩法与结果主张只来自源视频证据。

#### Scenario: 填写达人推广 Brief
- **WHEN** 用户创建 H5 小游戏推广任务
- **THEN** 页面要求填写游戏名称、目标人群并至少选择一个目标平台
- **THEN** 页面不提供“保证转化率”或自由填写虚假奖励、收益与玩法主张的字段

#### Scenario: 上传过程中刷新页面
- **WHEN** 用户刷新存在有效 UploadSession 的页面
- **THEN** Web 从 API 恢复 Project 和上传状态并提供继续或重新上传动作

#### Scenario: 上传校验失败
- **WHEN** 服务端拒绝已上传媒体
- **THEN** 页面展示具体原因、影响和重新上传操作而不只显示通用错误

### Requirement: 提供任务列表与筛选
Task List SHALL 展示真实 Project 状态、缩略图、当前阶段和更新时间，并 SHALL 支持搜索、状态过滤和排序。

#### Scenario: 状态实时变化
- **WHEN** 列表中 Project 从运行进入成功、部分成功或失败
- **THEN** 行高、缩略图和主操作位置保持稳定且状态文字同步更新

### Requirement: 提供任务详情与阶段恢复
Task Detail SHALL 展示视频预览、阶段状态、高光、Clip、脚本、配音、字幕、封面和导出结果，并 SHALL 为失败阶段提供原因、重试和取消入口。

#### Scenario: 查看运行中任务
- **WHEN** 用户打开正在执行的 PipelineRun
- **THEN** 页面使用 REST 快照与 SSE 事件展示真实阶段状态和已完成产物
- **THEN** 页面不展示不可验证的总体百分比

#### Scenario: 重试失败阶段
- **WHEN** 用户确认重试一个可恢复失败阶段
- **THEN** 页面调用阶段重试接口并在新 attempt 创建后更新对应区域

### Requirement: 提供导出与平台包预览
Export 页面 SHALL 展示质检状态、视频规格、文件大小、封面、字幕和五个平台标题，并 SHALL 只允许下载合格产物。

#### Scenario: 导出仍在质检
- **WHEN** Export 尚未通过质检
- **THEN** 下载操作保持禁用并说明当前阶段，预览区域保持稳定尺寸

#### Scenario: 导出可用
- **WHEN** Export 通过质检
- **THEN** 用户可请求短期下载 URL，并可复制每个平台标题
- **THEN** 页面展示 Hook、CTA、主张 evidence 和推广就绪检查，不把通过状态表述为转化保证

#### Scenario: 查看推广视频组合结果
- **WHEN** Task Detail 或 Export 已取得候选成片
- **THEN** 页面展示封面、可播放 MP4、旁白、字幕和组合完整性检查结果
- **THEN** Voice、字幕、Hook、CTA 或封面任一缺失时页面展示失败原因和恢复动作，而不是显示生成成功

### Requirement: 实现完整交互状态
每个异步区域 SHALL 实现 Loading、Empty、Error、Success、Disabled 和 Cancelled 状态，且表单错误 MUST 位于对应字段下方。

#### Scenario: 数据正在加载
- **WHEN** 页面等待任务或资产数据
- **THEN** 页面显示接近最终布局尺寸的 Skeleton 而不是通用旋转加载器

#### Scenario: 操作失败
- **WHEN** API 返回可恢复错误
- **THEN** 页面展示原因和下一步动作，并保持用户已输入的有效配置

### Requirement: 遵循 UI、响应式和无障碍规范
Web 应用 SHALL 遵循 `docs/ui-guidelines.md` 的主题、颜色、尺寸、组件、键盘、对比度和 reduced motion 约束。

#### Scenario: 移动端完成核心流程
- **WHEN** 用户在 375 x 812 视口上传、查看任务、重试和下载
- **THEN** 核心操作可见且页面无横向溢出、遮挡、布局跳动或按钮换行

#### Scenario: 仅键盘完成核心流程
- **WHEN** 用户不使用指针设备完成上传、筛选、进入任务、重试和下载
- **THEN** 所有操作均可到达和触发，焦点清晰，图标按钮具有 Tooltip 和可访问名称
