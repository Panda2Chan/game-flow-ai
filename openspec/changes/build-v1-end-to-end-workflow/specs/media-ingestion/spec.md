## ADDED Requirements

### Requirement: 创建项目与上传会话
系统 SHALL 为每个源视频创建唯一 Project 和短期上传会话，并向浏览器提供对象存储签名上传信息。视频字节 MUST NOT 流经 NestJS API、PostgreSQL 或 Redis。

#### Scenario: 创建有效上传会话
- **WHEN** 用户选择符合配置约束的 MP4 或 MOV 并提交文件名、大小和 MIME
- **THEN** 系统创建 Project、UploadSession 和服务端生成的私有对象键
- **THEN** 系统返回带有效期的签名上传信息和上传会话标识

#### Scenario: 请求超过限制的上传
- **WHEN** 文件声明大小或类型超过服务端配置限制
- **THEN** 系统拒绝创建上传会话并返回稳定错误码、限制值和恢复说明

### Requirement: 支持直传进度与取消
系统 SHALL 允许浏览器直接上传对象存储并展示真实字节进度，且 SHALL 支持取消未完成上传。

#### Scenario: 完成对象存储直传
- **WHEN** 浏览器上传所有分片并提交完成确认
- **THEN** 系统验证对象存在、大小和分片信息后将上传会话标记为完成
- **THEN** 系统创建或关联唯一源视频 Asset 并进入媒体校验阶段

#### Scenario: 取消进行中的上传
- **WHEN** 用户取消尚未完成的上传会话
- **THEN** 系统中止未完成的分片上传或安排清理临时对象
- **THEN** Project 保持可重新上传状态且不启动媒体处理

### Requirement: 验证真实媒体内容
系统 SHALL 校验扩展名、MIME、文件魔数和 FFprobe 结果，并 SHALL 提取时长、尺寸、帧率、编码、视频流和音频流元数据。

#### Scenario: 接收有效游戏录屏
- **WHEN** Media Worker 探测到可解码的视频流且媒体位于配置限制内
- **THEN** 系统持久化媒体元数据、校验和及 FFprobe 版本
- **THEN** 系统将源 Asset 标记为可供流水线使用

#### Scenario: 文件扩展名伪装
- **WHEN** 文件名为 MP4 或 MOV 但文件魔数或 FFprobe 表明它不是可解码视频
- **THEN** 系统将媒体校验标记为不可重试失败
- **THEN** 系统不启动任何 AI 阶段并向用户提供重新上传动作

#### Scenario: 有效视频没有音轨
- **WHEN** FFprobe 检测到有效视频流但没有音频流
- **THEN** 系统允许视频进入视觉分析流程并将源音频转写标记为不适用

### Requirement: 上传完成确认幂等
系统 SHALL 使上传完成确认具备幂等性，重复请求 MUST NOT 创建重复 Project、Asset、PipelineRun 或队列任务。

#### Scenario: 重复确认同一上传
- **WHEN** 客户端因超时对已成功的上传会话再次提交相同完成确认
- **THEN** 系统返回同一个 Project 和源 Asset
- **THEN** 系统不重复调度媒体校验

#### Scenario: 使用冲突信息重复确认
- **WHEN** 客户端对已完成上传会话提交不同对象信息或校验和
- **THEN** 系统拒绝请求并记录冲突审计信息

### Requirement: 保护上传与对象访问
系统 SHALL 使用私有存储桶、短期签名 URL、服务端生成的对象键和最小权限凭证。日志 MUST NOT 保存完整签名 URL、访问密钥或媒体内容。

#### Scenario: 签名 URL 过期
- **WHEN** 浏览器使用过期签名上传或下载对象
- **THEN** 对象存储拒绝请求且 API 可在会话仍有效时签发新 URL

#### Scenario: 用户文件名包含路径字符
- **WHEN** 上传文件名包含路径遍历或 Shell 特殊字符
- **THEN** 系统仅将文件名保存为显示元数据并继续使用服务端生成的安全对象键

