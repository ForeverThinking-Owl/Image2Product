#pragma once
#include <array>
#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <vector>

namespace i2p::projective {
using Point=std::array<double,2>;
using Quad=std::array<Point,4>;
using Matrix=std::array<double,9>;
inline void check_point(const Point& p,int w,int h){
  if(!std::isfinite(p[0])||!std::isfinite(p[1])||p[0]<0||p[1]<0||p[0]>w-1||p[1]>h-1)
    throw std::invalid_argument("point outside original image pixel coordinates");
}
// Same normalization and elimination order as the reviewed compatibility kernel.
inline std::array<double,8> solve(std::array<std::array<double,9>,8> m){
  for(int j=0;j<8;++j){
    int p=j;
    for(int i=j+1;i<8;++i)if(std::abs(m[i][j])>std::abs(m[p][j]))p=i;
    if(std::abs(m[p][j])<1e-11)throw std::invalid_argument("degenerate homography");
    std::swap(m[p],m[j]);
    const double q=m[j][j];
    for(int k=j;k<=8;++k)m[j][k]/=q;
    for(int i=0;i<8;++i)if(i!=j){
      const double z=m[i][j];
      for(int k=j;k<=8;++k)m[i][k]-=z*m[j][k];
    }
  }
  std::array<double,8> result{};
  for(int i=0;i<8;++i)result[i]=m[i][8];
  return result;
}
inline Matrix inverse(const Matrix& m){
  const auto [a,b,c,d,e,f,g,h,i]=m;
  Matrix cof{e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d};
  const double det=a*cof[0]+b*cof[3]+c*cof[6];
  if(!std::isfinite(det)||std::abs(det)<1e-10)throw std::invalid_argument("singular homography");
  for(auto& v:cof)v/=det;
  return cof;
}
inline Point project(const Matrix& m,const Point& p){
  const auto [x,y]=p;
  const double z=m[6]*x+m[7]*y+m[8];
  if(!std::isfinite(z)||std::abs(z)<1e-10)throw std::invalid_argument("point at projective infinity");
  Point v{(m[0]*x+m[1]*y+m[2])/z,(m[3]*x+m[4]*y+m[5])/z};
  if(!std::isfinite(v[0])||!std::isfinite(v[1]))throw std::invalid_argument("nonfinite projective coordinate");
  return v;
}
struct Rectification{
  std::vector<Point> uv;
  Matrix unit_to_image;
  double corner_error_px;
};
inline Rectification rectify(int w,int h,const Quad& q,const std::vector<Point>& points){
  if(w<16||h<16||w>100000||h>100000||points.size()>1024)throw std::invalid_argument("invalid image dimensions or point count");
  double cx=0,cy=0,xmin=q[0][0],xmax=xmin,ymin=q[0][1],ymax=ymin;
  for(const auto& p:q){
    check_point(p,w,h);cx+=p[0];cy+=p[1];
    xmin=std::min(xmin,p[0]);xmax=std::max(xmax,p[0]);ymin=std::min(ymin,p[1]);ymax=std::max(ymax,p[1]);
  }
  cx/=4;cy/=4;
  const double scale=std::max(xmax-xmin,ymax-ymin);
  if(scale<8)throw std::invalid_argument("front face too small");
  Quad normalized{};
  for(int k=0;k<4;++k)normalized[k]={(q[k][0]-cx)/scale,(q[k][1]-cy)/scale};
  for(int k=0;k<4;++k){
    const auto &a=normalized[k],&b=normalized[(k+1)%4],&c=normalized[(k+2)%4];
    const double cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
    if(cross<=1e-5||std::hypot(b[0]-a[0],b[1]-a[1])*scale<8)
      throw std::invalid_argument("corners must form a sufficiently large, convex clockwise quadrilateral");
  }
  constexpr Quad corners{{{0,0},{1,0},{1,1},{0,1}}};
  std::array<std::array<double,9>,8> A{};
  for(int k=0;k<4;++k){
    const auto [u,v]=corners[k];const auto [x,y]=normalized[k];
    A[k*2]={u,v,1,0,0,0,-x*u,-x*v,x};
    A[k*2+1]={0,0,0,u,v,1,-y*u,-y*v,y};
  }
  const auto solution=solve(A);
  Matrix H{};std::copy(solution.begin(),solution.end(),H.begin());H[8]=1;
  const auto inv=inverse(H);
  for(const auto& p:corners)if(H[6]*p[0]+H[7]*p[1]+1<=1e-5)
    throw std::invalid_argument("unstable face crossing camera horizon");
  Matrix pixel{scale*H[0]+cx*H[6],scale*H[1]+cx*H[7],scale*H[2]+cx,
    scale*H[3]+cy*H[6],scale*H[4]+cy*H[7],scale*H[5]+cy,H[6],H[7],1};
  double error=0;
  for(int k=0;k<4;++k){
    const auto p=project(pixel,corners[k]);
    error=std::max(error,std::hypot(p[0]-q[k][0],p[1]-q[k][1]));
  }
  if(error>1e-5*scale)throw std::invalid_argument("homography corner mapping failed");
  Rectification result{{},pixel,error};
  result.uv.reserve(points.size());
  for(const auto& p:points){
    check_point(p,w,h);
    result.uv.push_back(project(inv,{(p[0]-cx)/scale,(p[1]-cy)/scale}));
  }
  return result;
}
}
