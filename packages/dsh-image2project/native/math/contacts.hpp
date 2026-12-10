#pragma once
#include "geometry.hpp"

namespace i2p::geometry {
struct Box{Vec3 origin,size;};
struct FaceBound{int axis;double lo,hi;};
struct Contact{
  std::size_t from,to;
  int axis;
  double coordinate,area;
  std::array<FaceBound,2> bounds;
};
inline std::vector<Contact> face_contacts(const std::vector<Box>& boxes){
  if(boxes.empty()||boxes.size()>512)throw std::invalid_argument("invalid part array");
  for(const auto& b:boxes)(void)box_projections(b.origin,b.size);
  constexpr double eps=1e-7;
  std::vector<Contact> contacts;
  for(std::size_t i=0;i<boxes.size();++i)for(std::size_t j=i+1;j<boxes.size();++j){
    const auto& a=boxes[i];const auto& b=boxes[j];
    double lo[3]{},hi[3]{},len[3]{};
    int flat=0,open=0,axis=-1;
    std::array<FaceBound,2> bounds{};
    double area=1;
    for(int k=0;k<3;++k){
      lo[k]=std::max(a.origin[k],b.origin[k]);hi[k]=std::min(a.origin[k]+a.size[k],b.origin[k]+b.size[k]);len[k]=hi[k]-lo[k];
      if(std::abs(len[k])<=eps){++flat;axis=k;}
      if(len[k]>eps){if(open<2)bounds[open]={k,lo[k],hi[k]};++open;area*=len[k];}
    }
    if(open==3)throw std::invalid_argument("interfering parts at indices "+std::to_string(i)+" / "+std::to_string(j));
    if(flat==1&&open==2)contacts.push_back({i,j,axis,(lo[axis]+hi[axis])/2,area,bounds});
  }
  return contacts;
}
}
