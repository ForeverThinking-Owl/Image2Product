#include "kernel.hpp"
#include <iomanip>
#include <iostream>
#include <locale>
#include <cstdlib>
#include <limits>
#include <string_view>
namespace {
double number(const char* s) {
  std::size_t n=0; const double v=std::stod(s,&n);
  if(n!=std::string_view(s).size()||!std::isfinite(v)) throw std::invalid_argument("invalid numeric input");
  return v;
}
int count(const char* s) {
  const double v=number(s); if(v<0||v>50||std::floor(v)!=v) throw std::invalid_argument("invalid count"); return static_cast<int>(v);
}
}
int main(int argc,char** argv){
  std::cout.imbue(std::locale::classic()); std::cout<<std::setprecision(std::numeric_limits<double>::max_digits10);
  try {
    if(argc==2&&std::string_view(argv[1])=="--version"){std::cout<<"i2p-native/0.1.0\n";return 0;}
    if(argc==5&&std::string_view(argv[1])=="even-openings"){
      std::cout<<"{\"value_mm\":"<<i2p::openings(number(argv[2]),number(argv[3]),count(argv[4]))<<"}\n";return 0;
    }
    if(argc!=8||std::string_view(argv[1])!="open-cabinet") throw std::invalid_argument("expected open-cabinet W H D t back shelf_count");
    const auto r=i2p::cabinet({number(argv[2]),number(argv[3]),number(argv[4]),number(argv[5]),number(argv[6]),count(argv[7])});
    std::cout<<"{\"kernel_version\":\"0.1.0\",\"internal_width_mm\":"<<r.inner<<",\"body_depth_mm\":"<<r.body<<",\"clear_opening_mm\":"<<r.gap<<",\"solid_volume_mm3\":"<<r.volume<<",\"parts\":[";
    bool first=true;for(const auto& p:r.panels){if(!first)std::cout<<',';first=false;
      std::cout<<"{\"id\":\""<<p.id<<"\",\"origin_mm\":{\"x\":"<<p.x<<",\"y\":"<<p.y<<",\"z\":"<<p.z<<"},\"size_mm\":{\"x\":"<<p.sx<<",\"y\":"<<p.sy<<",\"z\":"<<p.sz<<"}}";}
    std::cout<<"]}\n";return 0;
  } catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 2;}
}
