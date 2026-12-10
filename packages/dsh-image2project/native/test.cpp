#include "kernel.hpp"
#include <iostream>
void check(bool ok){if(!ok)throw std::runtime_error("fixture assertion failed");}
int main(){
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
