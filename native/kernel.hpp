#pragma once
#include <cmath>
#include <stdexcept>
#include <vector>
#include <string>
namespace i2p {
inline double mm(double v, bool zero=false) {
  if (!std::isfinite(v) || v < (zero ? 0.0 : 0.000001) || v > 100000.0) throw std::invalid_argument("invalid dimension in mm");
  return v;
}
inline double openings(double span, double thickness, int n) {
  mm(span); mm(thickness);
  if (n < 0 || n > 50) throw std::invalid_argument("invalid divider count");
  const double gap = (span - n * thickness) / (n + 1);
  if (gap <= 0) throw std::invalid_argument("nonpositive opening");
  return gap;
}
struct Panel { std::string id; double x,y,z,sx,sy,sz; };
struct Cabinet { double width,height,depth,thickness,back; int shelves; };
struct Layout { double inner,body,gap,volume; std::vector<Panel> panels; };
inline Layout cabinet(const Cabinet& c) {
  const double w=mm(c.width),h=mm(c.height),d=mm(c.depth),t=mm(c.thickness),b=mm(c.back,true);
  const double inner=w-2*t,body=d-b,gap=openings(h-2*t,t,c.shelves);
  if (inner<=0 || body<=0) throw std::invalid_argument("nonpositive cabinet interior");
  Layout r{inner,body,gap,0,{}};
  auto add=[&](const std::string& id,double x,double y,double z,double sx,double sy,double sz){
    constexpr double e=1e-7;
    if (sx<=0||sy<=0||sz<=0||x<0||y<0||z<0||x+sx>w+e||y+sy>d+e||z+sz>h+e) throw std::invalid_argument("panel outside envelope");
    for(const auto& p:r.panels) if(std::fmin(x+sx,p.x+p.sx)-std::fmax(x,p.x)>e && std::fmin(y+sy,p.y+p.sy)-std::fmax(y,p.y)>e && std::fmin(z+sz,p.z+p.sz)-std::fmax(z,p.z)>e) throw std::invalid_argument("overlapping panels");
    r.panels.push_back({id,x,y,z,sx,sy,sz}); r.volume+=sx*sy*sz;
  };
  add("side-L",0,0,0,t,body,h); add("side-R",w-t,0,0,t,body,h);
  add("bottom",t,0,0,inner,body,t); add("top",t,0,h-t,inner,body,t);
  for(int i=1;i<=c.shelves;++i) add("shelf-"+std::to_string(i),t,0,i*(gap+t),inner,body,t);
  if(b>0) add("back",0,body,0,w,b,h);
  return r;
}
}
