#pragma once
#include "geometry.hpp"
namespace i2p::manufacturing {
struct Blank{double u,v;};
inline Blank panel_blank(double u,double v,double ul,double ur,double vl,double vr){
  mm(u);mm(v);
  for(double b:{ul,ur,vl,vr})geometry::bounded(b,0,20);
  const double a=u-ul-ur,b=v-vl-vr;
  if(a<=0||b<=0)throw std::invalid_argument("edge bands consume panel");
  return {a,b};
}
struct PanelMetrics{double area,perimeter,volume,mass;};
inline PanelMetrics panel_metrics(double u,double v,double t,double rho){
  mm(u);mm(v);mm(t);geometry::bounded(rho,0.000001,100000);
  return {u*v,2*(u+v),u*v*t,u*v*t*rho*1e-9};
}
}
