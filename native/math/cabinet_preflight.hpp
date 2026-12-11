#pragma once
#include "../kernel.hpp"
#include <array>
#include <optional>
#include <string>

namespace i2p::furniture {
struct Preflight{
  std::optional<double> inner,body,clear,volume;
  std::optional<int> opening_count,part_count;
  std::vector<std::string> conflicts;
  bool geometry_failed=false,solved=false;
};
inline Preflight preflight(int mask,const std::array<double,6>& v){
  if(mask<0||mask>63)throw std::invalid_argument("invalid parameter presence mask");
  const auto has=[&](int i){return (mask&(1<<i))!=0;};
  for(int i=0;i<5;++i)if(has(i))mm(v[i],i==4);
  if(has(5)&&(v[5]<0||v[5]>50||std::floor(v[5])!=v[5]||!std::isfinite(v[5])))throw std::invalid_argument("invalid shelf count");
  const auto [w,h,d,t,b,n]=v;
  Preflight r;
  if(has(0)&&has(3)){
    const double x=w-2*t;
    if(x<=0)r.conflicts.push_back("NO_INTERNAL_WIDTH");else r.inner=x;
  }
  if(has(2)&&has(4)){
    const double x=d-b;
    if(x<=0)r.conflicts.push_back("NO_BODY_DEPTH");else r.body=x;
  }
  if(has(1)&&has(3)){
    const double span=h-2*t;
    if(span<0.000001)r.conflicts.push_back("NO_INTERNAL_HEIGHT");
    else if(has(5)){
      try{r.clear=openings(span,t,static_cast<int>(n));}
      catch(const std::invalid_argument&){r.conflicts.push_back("NO_SHELF_CLEARANCE");}
    }
  }
  if(has(5))r.opening_count=static_cast<int>(n)+1;
  if(has(5)&&has(4))r.part_count=4+static_cast<int>(n)+(b>0?1:0);
  if(mask==63&&r.conflicts.empty()){
    try{
      const auto result=cabinet({w,h,d,t,b,static_cast<int>(n)});
      r.inner=result.inner;r.body=result.body;r.clear=result.gap;r.volume=result.volume;
      r.part_count=static_cast<int>(result.panels.size());r.solved=true;
    }catch(const std::invalid_argument&){r.geometry_failed=true;}
  }
  return r;
}
}
