#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <memory>
#include <numeric>
#include <stdexcept>
#include <tuple>
#include <vector>

namespace i2p::nesting {
inline constexpr double epsilon=1e-7;
inline constexpr std::size_t max_nodes=8192;
struct Rect {double x,y,w,h;};
struct Stock {double u,v,kerf,trim_u0,trim_u1,trim_v0,trim_v1;int max_sheets;};
struct Piece {double u,v;bool rotate;int rank;};
inline double bounded(double x,double lo,double hi){
  if(!std::isfinite(x)||x<lo||x>hi)throw std::invalid_argument("invalid stock or piece dimension");
  return x;
}
inline Rect usable(const Stock& s){
  bounded(s.u,1e-6,100000);bounded(s.v,1e-6,100000);bounded(s.kerf,0,100);
  for(double x:{s.trim_u0,s.trim_u1,s.trim_v0,s.trim_v1})bounded(x,0,10000);
  if(s.max_sheets<1||s.max_sheets>1000)throw std::invalid_argument("invalid stock limit");
  Rect r{s.trim_u0,s.trim_v0,s.u-s.trim_u0-s.trim_u1,s.v-s.trim_v0-s.trim_v1};
  if(r.w<=0||r.h<=0)throw std::invalid_argument("trim consumes stock");
  return r;
}
inline void validate_pieces(const std::vector<Piece>& pieces){
  if(pieces.empty()||pieces.size()>512)throw std::invalid_argument("invalid piece count");
  std::vector<bool> ranks(pieces.size());
  for(const auto& p:pieces){
    bounded(p.u,1e-6,100000);bounded(p.v,1e-6,100000);
    if(p.rank<0||static_cast<std::size_t>(p.rank)>=pieces.size()||ranks[p.rank])throw std::invalid_argument("invalid piece ordering");
    ranks[p.rank]=true;
  }
}
// Numeric, preorder representation. A free leaf has kind 0; a piece has
// kind 1 and a=inventory index, b=rotation flag; a cut has kind 2,
// a=axis (0 for u, 1 for v), b=offset, k=declared kerf.
using Row=std::array<double,8>;
using FlatSheet=std::vector<Row>;
using FlatPlan=std::vector<FlatSheet>;
struct Report {
  std::size_t sheets=0,pieces=0,cut_count=0;
  double part_area=0,kerf_area=0,free_area=0,trim_area=0,utilization=0;
};

// Independent verifier: reconstruct the expected child rectangles from stock
// and cut offsets, not from the planner's search or supplied child positions.
inline Report verify(const Stock& stock,const std::vector<Piece>& pieces,const FlatPlan& sheets){
  const Rect root=usable(stock);validate_pieces(pieces);
  if(sheets.empty()||sheets.size()>static_cast<std::size_t>(stock.max_sheets))throw std::invalid_argument("invalid sheet count");
  const auto near=[](double a,double b){return std::isfinite(a)&&std::abs(a-b)<=epsilon*std::max(1.0,std::abs(b));};
  std::vector<bool> found(pieces.size());Report report;report.sheets=sheets.size();
  std::size_t visited=0;
  const auto walk=[&](const auto& self,const FlatSheet& sheet,std::size_t& cursor,Rect r,std::size_t depth)->void{
    if(cursor>=sheet.size()||++visited>max_nodes||depth>1024)throw std::invalid_argument("invalid or oversized cut tree");
    const auto& n=sheet[cursor++];
    if(!std::all_of(n.begin(),n.end(),[](double v){return std::isfinite(v);}))throw std::invalid_argument("nonfinite cut node");
    if(r.w<=0||r.h<=0||!near(n[0],r.x)||!near(n[1],r.y)||!near(n[2],r.w)||!near(n[3],r.h))throw std::invalid_argument("rectangle mismatch");
    if(n[4]==0){report.free_area+=r.w*r.h;return;}
    if(n[4]==1){
      if(n[5]<0||n[5]>=static_cast<double>(pieces.size())||std::floor(n[5])!=n[5]||(n[6]!=0&&n[6]!=1))throw std::invalid_argument("invalid piece index or rotation");
      const auto i=static_cast<std::size_t>(n[5]);const auto& p=pieces[i];const bool rotated=n[6]==1;
      if(found[i]||(rotated&&!p.rotate))throw std::invalid_argument("duplicate piece or forbidden rotation");
      if(!near(r.w,rotated?p.v:p.u)||!near(r.h,rotated?p.u:p.v))throw std::invalid_argument("piece dimension mismatch");
      found[i]=true;++report.pieces;report.part_area+=r.w*r.h;return;
    }
    if(n[4]!=2||(n[5]!=0&&n[5]!=1)||!near(n[7],stock.kerf))throw std::invalid_argument("invalid cut or kerf");
    const bool vertical=n[5]==0;const double total=vertical?r.w:r.h,a=n[6],k=stock.kerf;
    if(a<=0||total-a-k<=0)throw std::invalid_argument("invalid split");
    ++report.cut_count;report.kerf_area+=k*(vertical?r.h:r.w);
    if(vertical){
      self(self,sheet,cursor,{r.x,r.y,a,r.h},depth+1);
      self(self,sheet,cursor,{r.x+a+k,r.y,r.w-a-k,r.h},depth+1);
    }else{
      self(self,sheet,cursor,{r.x,r.y,r.w,a},depth+1);
      self(self,sheet,cursor,{r.x,r.y+a+k,r.w,r.h-a-k},depth+1);
    }
  };
  for(const auto& sheet:sheets){
    std::size_t cursor=0;walk(walk,sheet,cursor,root,0);
    if(cursor!=sheet.size())throw std::invalid_argument("trailing cut nodes");
  }
  if(report.pieces!=pieces.size())throw std::invalid_argument("missing piece");
  const double area=sheets.size()*root.w*root.h,total=sheets.size()*stock.u*stock.v;
  if(!near(report.part_area+report.free_area+report.kerf_area,area))throw std::invalid_argument("area conservation failed");
  report.trim_area=total-area;report.utilization=report.part_area/total;return report;
}

namespace planner {
struct Node {
  Rect r;int kind=0;double a=0,b=0,k=0;
  std::unique_ptr<Node> first,second;
  explicit Node(Rect rect):r(rect){}
};
inline std::unique_ptr<Node> leaf(Rect r){return std::make_unique<Node>(r);}
inline std::unique_ptr<Node> split(Rect r,int axis,double offset,double kerf,std::unique_ptr<Node> first,std::unique_ptr<Node> second){
  auto n=leaf(r);n->kind=2;n->a=axis;n->b=offset;n->k=kerf;n->first=std::move(first);n->second=std::move(second);return n;
}
inline std::unique_ptr<Node> place(Rect r,std::size_t index,double w,double h,bool rotated,double k){
  auto n=leaf({r.x,r.y,w,h});n->kind=1;n->a=static_cast<double>(index);n->b=rotated?1:0;
  if(r.h-h>epsilon)n=split({r.x,r.y,w,r.h},1,h,k,std::move(n),leaf({r.x,r.y+h+k,w,r.h-h-k}));
  if(r.w-w>epsilon)n=split(r,0,w,k,std::move(n),leaf({r.x+w+k,r.y,r.w-w-k,r.h}));
  return n;
}
struct Candidate{
  std::unique_ptr<Node>* slot=nullptr;
  double score=0,w=0,h=0;
  std::size_t sheet=0;double y=0,x=0;bool rotated=false;
  auto key()const{return std::tie(score,sheet,y,x,rotated);}
};
inline void find(std::unique_ptr<Node>& slot,const Piece& p,double k,std::size_t sheet,Candidate& best){
  auto& n=*slot;
  if(n.kind==2){find(n.first,p,k,sheet,best);find(n.second,p,k,sheet,best);return;}
  if(n.kind!=0)return;
  const auto fit=[&](double available,double need){return need<=available+epsilon&&(std::abs(available-need)<=epsilon||available-need>=k+epsilon);};
  for(int i=0;i<(p.rotate&&p.u!=p.v?2:1);++i){
    const bool rotated=i==1;const double w=rotated?p.v:p.u,h=rotated?p.u:p.v;
    if(!fit(n.r.w,w)||!fit(n.r.h,h))continue;
    Candidate c{&slot,n.r.w*n.r.h-w*h,w,h,sheet,n.r.y,n.r.x,rotated};
    if(!best.slot||c.key()<best.key())best=c;
  }
}
inline void flatten(const Node& n,FlatSheet& out){
  out.push_back({n.r.x,n.r.y,n.r.w,n.r.h,static_cast<double>(n.kind),n.a,n.b,n.k});
  if(n.kind==2){flatten(*n.first,out);flatten(*n.second,out);}
}
}
struct Plan {FlatPlan sheets;Report report;};
inline Plan plan(const Stock& stock,const std::vector<Piece>& pieces){
  const Rect root=usable(stock);validate_pieces(pieces);
  std::vector<std::size_t> order(pieces.size());std::iota(order.begin(),order.end(),0);
  std::sort(order.begin(),order.end(),[&](auto i,auto j){
    const auto& a=pieces[i];const auto& b=pieces[j];const double aa=a.u*a.v,bb=b.u*b.v;
    return aa!=bb?aa>bb:a.rank<b.rank;
  });
  std::vector<std::unique_ptr<planner::Node>> sheets;
  for(auto i:order){
    planner::Candidate best;
    for(std::size_t j=0;j<sheets.size();++j)planner::find(sheets[j],pieces[i],stock.kerf,j,best);
    if(!best.slot){
      if(sheets.size()>=static_cast<std::size_t>(stock.max_sheets))throw std::invalid_argument("stock limit exceeded");
      sheets.push_back(planner::leaf(root));planner::find(sheets.back(),pieces[i],stock.kerf,sheets.size()-1,best);
      if(!best.slot)throw std::invalid_argument("piece cannot fit stock with declared kerf/orientation");
    }
    const auto r=(*best.slot)->r;
    *best.slot=planner::place(r,i,best.w,best.h,best.rotated,stock.kerf);
  }
  Plan result;for(const auto& s:sheets){result.sheets.emplace_back();planner::flatten(*s,result.sheets.back());}
  result.report=verify(stock,pieces,result.sheets);return result;
}
}
