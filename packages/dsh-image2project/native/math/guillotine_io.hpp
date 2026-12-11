#pragma once
#include "guillotine.hpp"
#include <iostream>
#include <string>
#include <string_view>

namespace i2p::nesting::io {
inline double number(std::istream& in){
  double v;if(!(in>>v)||!std::isfinite(v))throw std::invalid_argument("invalid nesting input");return v;
}
inline int count(std::istream& in,int lo,int hi){
  const double v=number(in);if(v<lo||v>hi||std::floor(v)!=v)throw std::invalid_argument("invalid nesting count");return static_cast<int>(v);
}
inline void emit_report(std::ostream& out,const Report& r){
  out<<"{\"ok\":true,\"sheets\":"<<r.sheets<<",\"pieces\":"<<r.pieces<<",\"cut_count\":"<<r.cut_count
    <<",\"part_area_mm2\":"<<r.part_area<<",\"kerf_area_mm2\":"<<r.kerf_area<<",\"free_area_mm2\":"<<r.free_area
    <<",\"trim_area_mm2\":"<<r.trim_area<<",\"utilization\":"<<r.utilization<<'}';
}
inline void run(std::string_view op,std::istream& in,std::ostream& out){
  Stock s{number(in),number(in),number(in),number(in),number(in),number(in),number(in),count(in,1,1000)};
  const int n=count(in,1,512);std::vector<Piece> pieces;pieces.reserve(n);
  for(int i=0;i<n;++i)pieces.push_back({number(in),number(in),count(in,0,1)==1,count(in,0,n-1)});
  FlatPlan sheets;
  if(op=="guillotine-verify"){
    const int total=count(in,1,s.max_sheets);sheets.resize(total);
    std::size_t remaining=max_nodes;
    for(auto& sheet:sheets){
      const int size=count(in,1,static_cast<int>(remaining));remaining-=size;
      sheet.resize(size);for(auto& row:sheet)for(auto& v:row)v=number(in);
    }
  }else if(op!="guillotine-plan")throw std::invalid_argument("unknown nesting operation");
  std::string extra;if(in>>extra)throw std::invalid_argument("trailing nesting input");
  if(op=="guillotine-verify"){emit_report(out,verify(s,pieces,sheets));out<<'\n';return;}
  const auto result=plan(s,pieces);
  out<<"{\"sheets\":[";
  for(std::size_t i=0;i<result.sheets.size();++i){
    if(i)out<<',';out<<'[';
    const auto& sheet=result.sheets[i];
    for(std::size_t j=0;j<sheet.size();++j){
      if(j)out<<',';out<<'[';
      for(std::size_t k=0;k<sheet[j].size();++k){if(k)out<<',';out<<sheet[j][k];}
      out<<']';
    }
    out<<']';
  }
  out<<"],\"report\":";emit_report(out,result.report);out<<"}\n";
}
}
