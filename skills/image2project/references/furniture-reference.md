# 图片到开放柜体数学模型

先可用 i2p_furniture_detect_edges 提取候选像素：依赖本机 OpenCV + NumPy，可设置 I2P_VISION_PYTHON。第一次用实际主体 bbox 提取最多六个轮廓候选，核对原图后传入实际正面四角，第二次提取矫正平面内候选边线。算法用 Canny、凸轮廓近似、透视变换和概率 Hough；候选不等同于语义层板或真实尺寸。只接受人工/宿主核对的边线进入 i2p_furniture_reference，后者接收已建档 run 和真实识别 subject_id。坐标由具备可靠像素定位能力的宿主或用户提供，必须对应原图栅格方向/尺寸，不是缩略图、裁切图或 EXIF 自动旋转后的另一坐标系。多个主体先记录用户选择。找不到真实坐标时走已有手动参数/确认路线。

## 结构化观察
- front_quad_px：正面四角 [左上,右上,右下,左下]，每个为 [x,y] 像素坐标；完整、凸、可见，不补造遮挡角。
- features：open_front、rectangular、full_height_sides、inset_horizontal_panels、doors、drawers、vertical_dividers、all_shelves_visible、coplanar_front_edges。true/false 代表观察支持的事实；未知用 null/省略。back 为 present/absent/unknown，absent 只有能确认完整背部不存在才用。
- inner_edges：left/right/top/bottom，每条为两个像素端点；shelves：内部层板 top 与可选 bottom 边数组。若没有层板，必须显式 shelves:[] 且 all_shelves_visible=true 才能推断 0 层。标注必须与正面共面；内凹层板不能按正面矫正来量厚。无需猜隐藏边。
- camera：默认 {mode:"unknown"}；仅有真实证据时用 front_parallel（reference、square_pixels:true、undistorted:true）或 calibrated（reference、fx/fy/cx/cy、undistorted:true，对应当前图像，零 skew）。不能让 Agent 假造焦距、相机矩阵或正视声明。没有标定，仅能得到单位平面比例，不能从任意四边形推出宽高比。
- right_quad_px：可选右侧四角 [前上,后上,后下,前下]，前上、前下严格共用正面右边端点；右侧外边完整可见。仅在 calibrated 模式下且三轴一致时推导深高比。
- known_parameters：用户已提供的真实或期望名义参数，mm；不把猜测写成测量。只允许 width_mm,height_mm,depth_mm,panel_mm,back_mm,shelf_count；未知 null/省略。

返回 CANDIDATE_NEEDS_CONFIRMATION（支持的候选，用户需确认固定层板/外贴背板等假设）、NEED_PROFILE_EVIDENCE 或 UNSUPPORTED_PROFILE。真正的门、抽屉、竖隔板、非等距层板等不可强行套用此 profile。识别语义由宿主/用户负责，算法只验证声明与几何证据的适用性。

## 数学
注册函数 vision.rectify_plane、furniture.open_cabinet_reference_fit（均为 1.0.0）。归一化四点求单应矩阵 H，再用逆映射得到正面 u,v。标定内参 K 可用时，物理正面宽高比为 K^-1 H 前两列范数比，并检查矩形轴正交性；单面平行正视模式检查相对边等长与直角，仅在已确认平方像素及无显著畸变时给出建议。右侧外轮廓可标定时推导 D/H，检查与正面共享竖轴及相互垂直。角点重投影误差只是数值检验，不代表标注/相机/实物测量精度。边线斜率、等距开口偏差等阈值是当前拟合启发式，不是制造公差。可用同平面条带比例和基准尺寸估计统一板厚；多条证据不一致就留空。建议保留三位有效数字，全部标记非实测。

## 交互与绑定
将 reference_sha256 传入 i2p_furniture_parameters；离线网页含真实归档照片、标注叠加、缺失项、已算值。输入一个可靠基准尺寸后按比例补齐按钮；同一固定 suggestion 函数在浏览器与核心使用，不覆盖已有值。手工改动后需要重新确认。提交 JSON 到 i2p_furniture_save，核心复核数学约束与图片/识别/选择/分析内容摘要；不会把建议升级为实测。已有产品 revision 可保留 reference_binding；旧参考源变化时必须重新分析。图片里未确定的背板厚度、隐蔽连接、材料、公差、负载和工艺仍待确认。

已实现可选 OpenCV 像素候选提取器，没有通用 SAM 语义部件分割或全自动照片识别。已增加合成透视几何测试与文件绑定测试；实际照片/相机鲁棒性、更多家具模型、实时网页回传、生产放行仍需后续开发。

## 主动设计补全

数学拟合不猜测隐蔽原物尺寸；Agent 可以在拟合后通过 i2p_furniture_parameters.design_proposals 提出缺失的名义设计值，每项含 value 和 reason。只填空白，既有值及数学建议优先。网页单列理由，用户修改或确认，JSON 保留 proposals，Product IR 的 design_completion 记录建议和最终值是否一致。相同值并不证明实测或唯一来源。
