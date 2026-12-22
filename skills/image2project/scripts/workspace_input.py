"""Localized input vocabulary for workspace commands, search and table imports."""


class Brief:
    WIDTH_PATTERN = "宽(?:度)?|\\bwidth"
    HEIGHT_PATTERN = "高(?:度)?|\\bheight"
    DEPTH_PATTERN = "深(?:度)?|\\bdepth"
    COUNT = "(\\d+|[零一二两三四五六七八九十])"
    WARM_WHITE = "暖白"
    MATTE_WHITE = "哑光白"
    LIGHT_WOOD = "浅木纹"
    NATURAL_WOOD = "原木色"
    DARK_WOOD = "深木纹"
    WHITE = "白色"
    BLACK = "黑色"
    GREY = "灰色"
    TRIPLE_START = "(?:(宽深高|宽"
    DEPTH = "深"
    TRIPLE_MIDDLE = "高|w"
    TRIPLE_END = "\\s*(mm|cm|毫米|厘米|公分|米|m)?(?![\\d.a-z])"
    STORAGE_PRODUCTS = "书柜|书架|储物柜|置物架|\\b(?:bookcase|bookshelf|shelving)\\b"
    WIDTH = "宽"
    HEIGHT = "高"
    LENGTH_UNIT = "(?:mm|cm|毫米|厘米|公分|米|m)"
    RANGE_END = "?\\s*[-~～–至]\\s*\\d"
    TEXT_LENGTH = "(?:[零〇一二两三四五六七八九十百千万半]\\s*(?:毫米|厘米|公分|米)|\\d米[\\d零一二两三四五六七八九半])"
    DIMENSION_SUFFIX = ")\\s*([宽深高])(?!度|"
    NUMERALS = "零一二三四五六七八九十"
    PAIR = "两"
    TWO = "二"
    LOAD_UNIT = "(?:kg|公斤|千克|牛顿|n(?![a-z])|磅|斤|克|吨|lbs?\\b|g\\b|kn\\b)"
    PER_SHELF = "(?:每(?:一)?(?:层(?:板)?|块(?:层板|隔板))|(?:each|per)\\s+shelf\\b)\\s*(?:均布|均匀|承受|承重|总载荷|总荷载|总负载|载荷|荷载|负载|放置|放|书籍|重量|载重|装|书|含自重|包括自重|total load|payload|load|holds?|books|\\s)*"
    LOAD_SUFFIX = "\\s*(kg\\b|kg(?=[\\u4e00-\\u9fff])|公斤|千克|牛顿|n(?![a-z]))"
    LOAD_START = "(?:[\\d零一二两三四五六七八九十百半]+)\\s*"
    SELF_WEIGHT = "|自重|总载荷|总荷载|整柜(?:承重|负载)|total load"
    TOTAL_WEIGHT = "总|含自重|包括自重|total"
    KG = "公斤"
    KILOGRAM = "千克"
    COLOR_BOUNDARY = "[，,。;；\\n]|(?=里面|内部|内侧|外面|外部|外侧|inside|outside)"
    EDGE_PATTERN = "封边|edge band"
    HARDWARE = "五金|hardware"
    INSIDE = "里面|内部|内侧|inside"
    OUTSIDE = "外面|外部|外侧|outside"
    FUTURE = "(?:以后|将来|未来|后续可能|later\\b|in future\\b)[^，,。;；\\n]*"
    FIXED_COUNT = "块(?:固定)?(层板|隔板)(?=改为|改成|调整为)"
    LIMIT_START = "(空间|墙边|可用|最大|限制|上限|最多|不超过|maximum\\s*|max\\s*)?\\s*(?:"
    LIMIT_END = ")\\s*(最多|不能超过|不超过|限制|上限|≤|<=|至多|最大|at most)?"
    BACK_PATTERN = "背板|back panel"
    BAND_PATTERN = "封边(?:带)?|edge band(?:ing)?"
    BOARD_THICKNESS = "(?:^|[，,。；; ])厚度|(?<!背)(?<!门)板厚(?:度)?|(?:侧板|层板|顶底板|板材)(?:均|都)?厚|thickness"
    MAX_DEFLECTION = "(?:最大允许|允许最大|允许|最大)挠度(?:不超过|≤|<=)?|挠度(?:上限|限值|不超过|≤|<=)|deflection limit"
    THICKNESS_SUFFIX = "\\s*(?:厚的?)?(背板|封边(?:带)?|厚板|厚层板)"
    BACK = "背板"
    BAND = "封边"
    SHELF_COUNT = "\\s*(?:块|个)?(?:固定|活动|可调|可拆)?(层板|隔板|格|shelves\\b|openings\\b)"
    CELL = "格"
    SHELVES = "(?:层板|隔板|shelves)"
    BOARD_COUNT = "\\s*块"
    ADJUSTABLE = "活动层板|可调层板|可拆层板|层板托|removable shelves|adjustable shelves"
    FIXED = "固定层板|fixed shelves"
    LEFT = "左开门|左铰链|左侧铰接|left hinged|left-hinged"
    RIGHT = "右开门|右铰链|右侧铰接|right hinged|right-hinged"
    REMOVE_FRONT = "去掉门板|去掉前板|不要门板|remove front"
    SET_ADJUSTABLE = "层板(?:改为|改成|换成|采用)(?:活动|可拆|可调)"
    SET_FIXED = "层板(?:改为|改成|换成|采用)固定"
    REMOVE_SHELVES = "取消层板|去掉层板|不要层板|无层板"
    REMOVE_BACK = "无背板|不要背板|去掉背板|no back"
    REMOVE_BAND = "不封边|去掉封边|no band"
    STORAGE_USE = "主要放书|收纳|储物|放置书|store books|storage"
    PANEL = "板式|panel construction|span layout"
    SINGLE_PANEL = "单块板|一块平板|single panel"
    SIDES = "两侧板|左右侧板|通高侧板|两块侧板|side panels"
    TOP_PANEL = "顶板|顶底板|工作面|台面|worktop"
    BOTTOM_PANEL = "底板|顶底板|bottom panel"
    EXCLUDE = "(?:无|去掉|不要)(?:"
    WORKTOP = "工作面|台面|worktop"
    PARTICLEBOARD = "刨花板|particleboard"
    MDF = "密度板|mdf"
    PLYWOOD = "胶合板|plywood"
    DELTA_START = "(增加|新增|添加|加上|多加|加|减少|减去|去掉|移除|删掉|删除|拿掉|减)\\s*"
    DELTA_END = "\\s*(?:块|个|片)?\\s*(?:固定|活动|可调)?(?:层板|隔板|搁板)"
    PROHIBITION = "不|勿|禁止|别"
    INCREASE = "增加"
    INSERT = "新增"
    APPEND = "添加"
    ADD_ON = "加上"
    MORE = "多加"
    ADD = "加"
    MULTI_DIGIT = "[一二两三四五六七八九十百]{2,}\\s*(?:块|个|片)?(?:固定|活动|可调)?(?:层板|隔板|搁板)"
    STORAGE = "储物"


class BriefConstraints:
    WIDTH_PATTERN = "宽度?|width"
    HEIGHT_PATTERN = "高度?|height"
    DEPTH_PATTERN = "深度?|depth"
    MATERIAL = "材料|材质|板材|material"
    THICKNESS = "板厚|thickness"
    DIVIDERS = "层板数量|层数|shelf count"
    SUPPORTS = "中撑|竖隔板|interior supports"
    MOUNT = "层板安装方式|shelf mounting"
    REDUCE_DEFLECTION = "降低挠度"
    LESS_DEFLECTION = "减少挠度"
    DEFLECTION = "挠度"
    COST = "成本"
    LOWER_COST = "降低成本"
    YIELD = "板材利用率"
    LESS_PROCESS = "减少加工"
    PROCESS = "加工量"
    HARDWARE = "五金数量"
    BALANCED = "均衡"
    CLEARANCE = "(?:(?:每格|单格)?净(宽|高)(?:度)?\\s*(?:至少|不少于|不小于|不低于|不得小于|≥|>=)|最小净(宽|高)|minimum clear (width|height)|clear (width|height)\\s*(?:at least|>=|≥))\\s*[:：]?\\s*(\\d+(?:\\.\\d+)?)\\s*(mm|cm|m|毫米|厘米|公分|米)"
    BUDGET = "(?:直接成本|成本预算|预算|direct cost|budget)\\s*(?:上限|不超过|不得超过|最多|at most|<=|≤)?\\s*[:：]?\\s*(\\d+(?:\\.\\d+)?)\\s*(元|人民币|[A-Z]{3})"
    LOCK = "(?:(?:请)?(?:保持|维持|锁定|不改变|不要改变|keep |preserve |lock )(.+?)(?:不变|不动| unchanged)?|(.+?)(?:保持不变|不变|不动| unchanged))"
    ENVELOPE = "外形尺寸|外部尺寸|整体尺寸|尺寸|外形|envelope|(?:overall )?dimensions"
    PRIORITY = "(?:优先|prioritize )(.+)|(.+?)(?:优先| first)"
    YIELD_FIRST = "利用率优先|优先利用率|yield first"
    COST_FIRST = "成本优先|优先成本|cost first"
    SEPARATOR = "\\s*(?:和|及|与|、| and )\\s*"
    KERF = "锯缝|kerf"
    TRIM = "修边|trim"
    ALLOWANCE = "单边加工余量|allowance per side"
    SET_VALUE = ")\\s*(?:改为|改成|为|=|to)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:毫米|mm)"
    WIDTH = "宽"
    YUAN = "元"
    CNY = "人民币"
    CLEAR_DIMENSION = "净[宽高]|clear (?:width|height)|预算|budget"


class CollaborativeReview:
    CONCEPT = "概念审核"
    SCHEME = "审核方案"
    CHECK_SCHEME = "检查方案"
    VERIFY_STRUCTURE = "复核结构"
    REVIEW_STRUCTURE = "审核结构"
    CHECK_STRUCTURE = "检查结构"
    CORRECT = "怎么修正"
    PROCESS = "审核工艺"
    SHOW_DELIVERY = "查看交付"
    CHECK_DELIVERY = "检查交付"
    INSPECTION = "检查检验计划"


class DesignIntegrity:
    DEPTH = "(?:净深|(?:clear|usable|internal)\\s+depth)\\s*(?:约|为|of|is|[:：≈])?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:mm|毫米)"
    SLIDES = "侧装(?:式)?滑轨|side[- ]mount(?:ed)? (?:guide|slide)"
    PANELS = "底板.{0,12}侧板.{0,12}后板|assembled from (?:separate )?panels"


class DesignTarget:
    DRAFT = "不批准|不导出|仅(?:做)?草案|只做草案|draft.only|do not (?:approve|export)|no (?:approval|export)"
    IMAGE = "图中|按图|图片|照片|参考图|如图|看图|原图|\\b(?:photos?|images?|pictured)\\b"


class DesktopCommand:
    CONFIRM = "确认"
    CONFIRM_PLAN = "确认方案"
    CONFIRM_DESIGN = "确认设计"
    CONFIRM_EXPORT = "确认并导出"
    EXPORT = "导出"
    RETRY = "重试"
    RESUME = "恢复"
    CONTINUE = "继续"
    VIEW = "查看"
    STATUS = "状态"
    HISTORY = "历史"
    ACCEPT_SUGGESTION = "按你的建议继续"
    REVIEW = "工程审阅"
    REPORT = "审阅报告"
    REFRESH_RULES = "刷新规则"


class DesktopGuide:
    DRAWINGS = "图纸"
    TECHNICAL_DRAWINGS = "工程图"
    MACHINING_DRAWINGS = "加工图"
    DRAWINGS_BOM = "图纸和物料清单"
    DELIVERY = "交付"
    PACKAGE = "交付包"
    OPEN_SOLIDS = "打开三维实体 · Open 3D solids"


class EditScope:
    UNIT = "\\s*(mm|cm|毫米|厘米|公分|米|m(?![a-z]))?"
    LINK = "\\s*(?:(?:[为是约取到:=：]|调整为|调整到|调到|调为|改成|改为|改到|设为|设置为|厚度?|仍为|is\\b|to\\b|of\\b)\\s*){0,3}"
    THICKNESS = "加厚|减薄|板厚(?:度)?|厚度?|thickness"
    DEPTH_PATTERN = "深度?|depth"
    WIDTH_PATTERN = "宽度?|width"
    HEIGHT_PATTERN = "高度?|height"
    BACK = "背板|back panel"
    EDGE = "封边|edge band"
    NEGATIVE = "不要|不用|(?<![识分区特类])别|不得|禁止|不许|无需|不再|不改|不去掉|不删除|不取消|不增加|不减少|\\b(?:do not|don't|never|not)\\b"
    KEEP = "不动|不变|保持|维持|不调整|不修改|保留原|\\b(?:unchanged|keep|preserve)\\b"
    REMOVE = "^不要(?:背板|层板|顶板|底板|门板|顶底板)$"
    GUARD = "^(?:其他|其余|其它|柜体|整体|外形|总尺寸|其他尺寸|其余尺寸|其他板件|其余板件|总深度?|总高度?|总宽度?)(?:保持)?(?:不变|不动|不改)$|^(?:keep )?(?:everything else|other parts|overall (?:depth|width|height)|envelope) unchanged$"
    SEPARATOR = "[，,。;；、\\n!！]+|\\.(?=\\s|$)|\\band\\s+(?=(?:keep|preserve)\\b)|(?:并且|并|同时)(?=保持|维持)"
    KEEP_OTHERS = "(?:do not|don't) change anything else|(?:keep )?(?:everything else|(?:all )?other dimensions) unchanged|(?:其他|其余|其它)(?:尺寸)?(?:保持)?(?:不变|不动|不改)"
    ONLY = "(?:只|仅|单独)(?:改|调整|修改|把|将|对)?\\s*(?:第|这块|该|层板|侧板|顶板|底板|隔板)|(?:层板|侧板|顶板|底板|隔板|门板)的?(?:板厚|厚度|宽度?|深度?|高度?)|\\b(?:shelf|divider|side panel|shelves)\\s+(?:depth|thickness|width|height)\\b"
    METRE = "米"
    CENTIMETRE = "厘米"
    CM = "公分"
    TOP = "上表面"
    BOTTOM = "下表面"
    FRONT = "正面"
    REAR = "背面"
    BAND = "封边"
    PREFIX = "(?:(?:请|只|仅|单独|把|将|修改|改|调整|设置|板件|部件|please\\b|only\\b|change\\b|set\\b|part\\b|panel\\b)\\s*)*"
    POSSESSIVE = "\\s*(?:的|'s)?\\s*("
    INVALID_UNIT = "\\d\\s*(?:英寸|英尺|寸|尺|公厘|分米|微米|公里|公尺|厘米米|公分米|inches|inch|in\\b|ft\\b|feet|dm\\b|km\\b|[″\\\"])"
    FROM = ")\\s*(?:由|从|from\\b)\\s*"
    TO = "\\s*(?:改为|改成|改到|调整为|调整到|调到|调为|变为|变成|到|至|to\\b)\\s*"
    CHANGE = ")\\s*(?:由|从|from\\b|改|变为|设为|设置为|调|to\\b)"
    EXISTING = "(?:请)?(?:不要|不用|无需|不必)新建项目"
    DEPTH = "深|depth"
    WIDTH = "宽|width"
    HEIGHT = "高|height"
    ENVELOPE = "柜体|整体|外形|总尺寸|envelope"
    CONTRAST = "但是|但要|改为.*改为|\\bbut\\b"
    DIVIDERS = "层板|隔板|dividers?|shelves"
    APPROVAL = "导出|批准|确认|export|approve"
    PART = "层板|隔板|搁板|侧板|顶板|底板|门板|背板|shel(?:f|ves)|divider"
    ORDINAL = "第\\s*[零〇一二两三四五六七八九十百\\d]+|倒数|最上|最下|中间|上数|下数|(?:上面|下面|顶部|底部|左边|右边|这|那|该)\\s*(?:的|一)?(?:块|层)|\\b(?:first|second|third|last|middle|\\d+(?:st|nd|rd|th))\\b"
    MEASURE = "块|层|板|厚|色|深度|宽度"
    SHELF = "层板|隔板|搁板|shelf|divider"
    SIZE = "厚|宽|高(?:度|\\s*\\d)|深(?:度|\\s*\\d)|封边.+\\d|thick|depth|width|height"
    EDIT = "改|调整|只|仅|change|only"
    UNIFORM = "均厚|都厚|所有板|全部板"


class GeometryReview:
    REVIEW = "几何审核"
    PACKAGE = "几何评议包"


class Handoff:
    BOARD = "板"
    QUANTITY = "数量"
    PART = "零件"
    DRAWING = "图号"
    NATIVE_DRAWING = "原生图号"
    REVISION = "版本"
    NUMBER = "编号"
    PANEL = "板号"


class ProjectAppearance:
    WALNUT = "胡桃木"
    WALNUT_COLOR = "胡桃色"
    DARK_WOOD = "深木纹"
    ASH = "白蜡木"
    WHITE_OAK = "白橡木"
    OAK = "橡木"
    LIGHT_WOOD = "浅木纹"
    BEECH = "榉木"
    NATURAL_WOOD = "原木色"
    WARM_WHITE = "暖白"
    IVORY = "米白"
    MATTE_WHITE = "哑光白"
    WHITE = "白色"
    FOREST = "墨绿"
    DARK_GREEN = "深绿"
    SAGE = "鼠尾草绿"
    CLAY = "陶土"
    NAVY = "藏蓝"
    GREY = "灰色"
    GRAPHITE = "炭黑"
    BLACK = "黑色"
    BRASS = "黄铜"
    NICKEL = "镍色"
    MATTE = "哑光|亚光|matte"
    GLOSS = "高光|亮光|gloss"
    HORIZONTAL = "横纹|横向木纹|across grain|grain v"
    VERTICAL = "竖纹|纵向木纹|grain u"
    SHORT_EDGE = "沿短边|grain along short"
    LONG_EDGE = "沿长边|grain along long"


class ProjectAudit:
    ENGINEERING = "工程审查"
    AUDIT = "审查"
    PROJECT = "项目审查"
    DELIVERY = "交付检查"
    RISK = "风险评估"


class ProjectInstallation:
    ASSEMBLY = "装配"
    INSTALL = "安装"
    GUIDE = "装配指导"
    EXPLODED = "爆炸图"
    ORDER = "安装顺序"


class ProjectQuality:
    QUALITY = "质量"
    CONTROL = "质检"
    CHECK = "检验"
    FIRST = "首检"
    FIRST_ARTICLE = "首件检验"
    REJECT = "不合格"


class ProjectStock:
    NESTING = "排料"
    MATERIALS = "物料"
    COST = "成本"
    OFFCUTS = "余料"


class Session:
    PLAN = "设计决策"
    CHECK_PLAN = "验证计划"
    TRACE = "失败追溯"
    OPTIMIZE = "优化"


SEARCH = {
    "engineering.shelf_beam": "层板挠度 应力",
    "engineering.beam_sizing_ratios": "厚度反求 跨度反求 挠度",
    "engineering.floor_equilibrium": "支承平衡 抗倾覆",
    "engineering.interface_envelope": "接口配合",
    "geometry.face_contacts": "接触面积",
    "geometry.contact_graph": "接触拓扑",
    "geometry.box_motion": "运动碰撞",
    "geometry.centered_row": "等距排列",
    "geometry.even_openings": "等分净空",
    "geometry.member_layout": "构件布局",
    "geometry.rounded_sweep": "旋转投影",
    "geometry.sweep_matrix": "扫掠碰撞",
    "manufacturing.layered_assembly": "分层装配",
    "manufacturing.nesting_optimize": "排料优化",
    "manufacturing.nesting_verify": "排料复核",
    "manufacturing.panel_blank": "开料封边",
    "manufacturing.panel_metrics": "板件面积体积质量",
    "panel.analyze": "板式家具 柜体分析",
    "panel.parts": "零件 板件",
    "panel.connections": "连接",
    "panel.assembly": "装配",
    "panel.structure": "结构",
    "panel.cost": "成本",
    "panel.materials": "材料",
    "panel.quality": "质量",
    "mechanics.beam": "梁挠度 剪切",
    "mechanics.structural_stiffness": "刚度",
    "mechanics.structural_load": "受力 载荷",
    "mechanics.vertical_strength": "立柱强度",
    "mechanics.rigid_stability": "稳定性",
    "assembly.pose": "装配姿态",
    "assembly.motion": "装配运动",
    "profile.design": "异形零件加工图 榫卯 圆榫 连接",
    "tolerance.linear_chain": "公差链",
    "cad.panel": "板件",
    "cad.profile": "轮廓",
}


PRIVATE_TERMS = (
    r"(?:user|assistant|system|用户|助手)\s*[:：]|[0-9a-f]{32}|"
    r"身份证|客户姓名|联系电话|联系方式|保密|机密|勿传|不要上传|confidential|do not share|"
)
