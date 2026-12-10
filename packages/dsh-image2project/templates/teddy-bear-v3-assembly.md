# 缝制工序单 — Teddy bear - head, body, arms, legs (200 mm)

## 0. 裁片

| 片 | 数量 | 缝法 |
|---|---|---|
| GORE | 8 | 机缝 |
| EAR | 4 | 手缝（翻面后） |
| BODY | 2 | 机缝 |
| GUSSET | 1 | 机缝 |
| LEG | 2 | 机缝 |
| LEG_PAD | 2 | 手缝（翻面后） |
| ARM | 2 | 机缝 |
| ARM_CAP | 2 | 手缝（翻面后） |

**全部裁片必须同向裁剪（顺毛一致）**，否则成品会出现颜色分块。

## 1. 描线与标记

- 橙色缝线描到布**反面**；
- 蓝色 **+** 是对位点，布边剪 2–3 mm 小口；
- 黑色箭头是顺毛方向，橙色虚线是拉伸方向。

## 2. 缝合顺序（由缝线图推导）

 1. **GORE#1**  +  **GORE#2**   —  GORE.left  <->  GORE.right
 2. **GORE#3**  +  **GORE#4**   —  GORE.left  <->  GORE.right
 3. **GORE#5**  +  **GORE#6**   —  GORE.left  <->  GORE.right
 4. **GORE#7**  +  **GORE#8**   —  GORE.left  <->  GORE.right
 5. **EAR#1**  +  **EAR#2**   —  EAR.rim  <->  EAR.rim
 6. **EAR#3**  +  **EAR#4**   —  EAR.rim  <->  EAR.rim
 7. **BODY#1**  +  **GUSSET#1**   —  BODY.outer  <->  GUSSET.long
 8. **LEG#1**  +  **LEG#2**   —  LEG.seam_low  <->  LEG.seam_high
 9. **ARM#1**  +  **ARM#2**   —  ARM.seam_low  <->  ARM.seam_high
10. **BODY#2**  +  **BODY#1+GUSSET#1**   —  BODY.outer  <->  GUSSET.long
11. **LEG#1+LEG#2**  +  **LEG_PAD#1**   —  LEG.big_rim  <->  LEG_PAD.rim
12. **ARM#1+ARM#2**  +  **ARM_CAP#1**   —  ARM.small_rim  <->  ARM_CAP.rim
13. **GORE#1+GORE#2**  +  **GORE#3+GORE#4**   —  GORE.left  <->  GORE.right
14. **GORE#5+GORE#6**  +  **GORE#7+GORE#8**   —  GORE.left  <->  GORE.right
15. **EAR#1+EAR#2**  +  **EAR#3+EAR#4**   —  EAR.rim  <->  EAR.rim
16. **LEG#1+LEG#2+LEG_PAD#1**  +  **LEG_PAD#2**   —  LEG.big_rim  <->  LEG_PAD.rim
17. **ARM#1+ARM#2+ARM_CAP#1**  +  **ARM_CAP#2**   —  ARM.small_rim  <->  ARM_CAP.rim
18. **GORE#1+GORE#2+GORE#3+GORE#4**  +  **GORE#5+GORE#6+GORE#7+GORE#8**   —  GORE.left  <->  GORE.right

## 3. 环缝（整圈对整圈）

- **neck**： A = BODY.top x2 + GUSSET.end x2 ； B = GORE.neck x8
    - body neck rim against the head's neck rim

环缝前先**四等分打对位点**，整圈均分，否则会拧。

## 4. 未定义的部分

- **四肢与身体的连接方式尚未定义**：模板里没有四肢在身体上的开口，工序到此为止。
- 翻面、填棉、封口不在缝线图里，需人工判断。
- 耳朵、端盖建议最后手缝，机器缝容易歪。

---

本单由 engine/assembly.py 从模板的缝线图推导，不是手写清单。