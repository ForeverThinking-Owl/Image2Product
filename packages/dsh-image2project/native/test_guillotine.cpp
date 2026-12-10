#include "math/guillotine.hpp"
#include <iostream>
using namespace i2p::nesting;
void check(bool ok){if(!ok)throw std::runtime_error("nesting fixture failed");}
template<class F> void reject(F f){bool bad=false;try{f();}catch(const std::invalid_argument&){bad=true;}check(bad);}
int main(){
  Stock stock{1000,600,3,5,5,5,5,5};
  std::vector<Piece> pieces{{400,250,false,0},{400,250,false,1},{500,200,true,2}};
  const auto p=plan(stock,pieces);
  check(p.sheets.size()==1&&p.report.pieces==3&&p.report.kerf_area>0);
  check(plan(stock,pieces).sheets==p.sheets);
  check(verify(stock,pieces,p.sheets).part_area==300000);
  auto tampered=p.sheets;tampered[0][0][7]=0;reject([&]{verify(stock,pieces,tampered);});
  tampered=p.sheets;tampered[0].pop_back();reject([&]{verify(stock,pieces,tampered);});
  tampered=p.sheets;tampered[0].push_back(tampered[0].back());reject([&]{verify(stock,pieces,tampered);});
  reject([&]{plan(stock,{{1001,10,false,0}});});
  reject([&]{plan({1000,600,3,0,0,0,0,1},{{1000,600,false,0},{1000,600,false,1}});});
  const auto rotated=plan({100,200,0,0,0,0,0,1},{{180,90,true,0}});
  check(rotated.report.pieces==1);reject([&]{plan({100,200,0,0,0,0,0,1},{{180,90,false,0}});});
  reject([&]{verify({100,200,0,0,0,0,0,1},{{180,90,false,0}},rotated.sheets);});
  std::cout<<"native guillotine fixtures passed\n";
}
