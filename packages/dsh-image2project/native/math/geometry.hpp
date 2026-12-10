#pragma once
#include "../kernel.hpp"
#include <array>
#include <algorithm>
#include <limits>
namespace i2p::geometry {
inline double bounded(double v,double lo,double hi){
  if(!std::isfinite(v)||v<lo||v>hi)throw std::invalid_argument("numeric domain");
  return v;
}
inline double planar_ratio(double anchor,double observed,double reference){
  mm(anchor);bounded(observed,0.000001,1e7);bounded(reference,0.000001,1e7);
  return anchor*observed/reference;
}
inline std::vector<double> centered_row(double span,double pitch,int n){
  mm(span);mm(pitch);
  if(n<1||n>1000)throw std::invalid_argument("invalid row count");
  const double first=(span-(n-1)*pitch)/2;
  if(first<0)throw std::invalid_argument("row does not fit span");
  std::vector<double> r; r.reserve(n);
  for(int i=0;i<n;++i)r.push_back(first+i*pitch);
  return r;
}
using Vec3=std::array<double,3>;
inline double dot(const Vec3& a,const Vec3& b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
inline Vec3 cross(const Vec3& a,const Vec3& b){return {a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]};}
inline double norm(const Vec3& a){return std::hypot(a[0],a[1],a[2]);}
struct VectorMetrics { double dot_product,norm_a,norm_b,distance;Vec3 cross_product; };
inline VectorMetrics vector_metrics(const Vec3& a,const Vec3& b){
  for(double v:a)bounded(v,-1e100,1e100);
  for(double v:b)bounded(v,-1e100,1e100);
  Vec3 d{a[0]-b[0],a[1]-b[1],a[2]-b[2]};
  return {dot(a,b),norm(a),norm(b),norm(d),cross(a,b)};
}
struct Projection {double u,v,width,height;};
inline std::array<Projection,3> box_projections(const Vec3& origin,const Vec3& size){
  for(double x:origin)bounded(x,-100000,100000);
  for(double x:size)mm(x);
  return {{{origin[0],origin[2],size[0],size[2]},
           {origin[1],origin[2],size[1],size[2]},
           {origin[0],origin[1],size[0],size[1]}}};
}
}
