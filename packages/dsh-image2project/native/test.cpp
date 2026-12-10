#include "kernel.hpp"
#include "numeric_policy.hpp"
#include <iostream>
void check(bool ok){if(!ok)throw std::runtime_error("fixture assertion failed");}
int main(){
  using namespace i2p::numeric_policy;
  check(format_number(pi_display)=="3.14159265");
  check(format_number(std::acos(-1.0))=="3.14159265");
  check(format_number(1.0/3)=="0.33333333");
  check(format_number(277.5)=="277.5"&&format_number(18)=="18");
  check(format_number(mm3_to_m3)=="1e-9"&&format_number(-1e-10)=="-1e-10");
  check(format_number(-0.0)=="0"&&format_number(1e21)=="1e21");
  check(format_number(e_display)=="2.71828183"&&format_number(sqrt2_display)=="1.41421356"&&format_number(golden_ratio_display)=="1.61803399");
  const auto x=i2p::cabinet({800,1200,350,18,5,3});
  check(x.inner==764&&x.body==345&&x.gap==277.5);
  check(x.panels.size()==8&&x.panels[4].z==295.5&&x.volume==43426200);
  check(i2p::cabinet({800,1200,350,18,0,0}).panels.size()==4);
  check(i2p::openings(100,10,2)==80.0/3);
  for(const auto& bad:{i2p::Cabinet{36,1200,350,18,5,3},i2p::Cabinet{800,80,350,18,5,3},i2p::Cabinet{800,1200,5,18,5,3},i2p::Cabinet{800,1200,350,18,5,51}}){
    bool rejected=false;try{(void)i2p::cabinet(bad);}catch(const std::invalid_argument&){rejected=true;}check(rejected);
  }
  std::cout<<"native fixtures passed\n";
}
