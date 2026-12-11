#include "kernel.hpp"
#include "math/geometry.hpp"
#include "math/manufacturing.hpp"
#include "math/structures.hpp"
#include "math/linear_algebra.hpp"
#include "math/contacts.hpp"
#include "math/projective.hpp"
#include "math/cabinet_preflight.hpp"
#include "math/guillotine_io.hpp"
#include <iomanip>
#include <iostream>
#include <locale>
#include <limits>
#include <string_view>
namespace {
double number(const char* s) {
  std::size_t n=0; const double v=std::stod(s,&n);
  if(n!=std::string_view(s).size()||!std::isfinite(v)) throw std::invalid_argument("invalid numeric input");
  return v;
}
int count(const char* s,int lo=0,int hi=50) {
  const double v=number(s); if(v<lo||v>hi||std::floor(v)!=v) throw std::invalid_argument("invalid count"); return static_cast<int>(v);
}
// Bulk numeric input avoids platform command-line limits.
double read_number(){
  double v;if(!(std::cin>>v)||!std::isfinite(v))throw std::invalid_argument("invalid numeric input");return v;
}
int read_count(int lo,int hi){
  const double v=read_number();if(v<lo||v>hi||std::floor(v)!=v)throw std::invalid_argument("invalid count");return static_cast<int>(v);
}
void end_input(){std::string extra;if(std::cin>>extra)throw std::invalid_argument("trailing numeric input");}
template<class V> void array(const V& v){std::cout<<'[';bool first=true;for(double x:v){if(!first)std::cout<<',';first=false;std::cout<<x;}std::cout<<']';}
}
int main(int argc,char** argv){
  std::cout.imbue(std::locale::classic());std::cout<<std::setprecision(std::numeric_limits<double>::max_digits10);
  try {
    if(argc<2)throw std::invalid_argument("missing operation");
    const std::string_view op=argv[1];
    if(argc==2&&op=="--version"){std::cout<<"i2p-native/0.5.0\n";return 0;}
    if(argc==2&&(op=="guillotine-plan"||op=="guillotine-verify")){
      i2p::nesting::io::run(op,std::cin,std::cout);return 0;
    }
    if(argc==2&&op=="face-contacts"){
      const int n=read_count(1,512);std::vector<i2p::geometry::Box> boxes(n);
      for(auto& b:boxes){for(double& v:b.origin)v=read_number();for(double& v:b.size)v=read_number();}
      end_input();
      const auto result=i2p::geometry::face_contacts(boxes);std::cout<<"{\"contacts\":[";
      bool first=true;for(const auto& c:result){
        if(!first)std::cout<<',';first=false;
        std::cout<<'['<<c.from<<','<<c.to<<','<<c.axis<<','<<c.coordinate<<','<<c.area;
        for(const auto& b:c.bounds)std::cout<<','<<b.axis<<','<<b.lo<<','<<b.hi;
        std::cout<<']';
      }
      std::cout<<"]}\n";return 0;
    }
    if(argc==2&&op=="rectify-plane"){
      const int w=read_count(16,100000),h=read_count(16,100000);
      i2p::projective::Quad q{};for(auto& p:q)for(double& v:p)v=read_number();
      std::vector<i2p::projective::Point> points(read_count(0,1024));
      for(auto& p:points)for(double& v:p)v=read_number();end_input();
      const auto r=i2p::projective::rectify(w,h,q,points);
      std::cout<<"{\"rectified_uv\":[";bool first=true;for(const auto& p:r.uv){if(!first)std::cout<<',';first=false;array(p);}
      std::cout<<"],\"unit_to_image_matrix\":";array(r.unit_to_image);
      std::cout<<",\"corner_mapping_error_px\":"<<r.corner_error_px<<"}\n";return 0;
    }
    if(argc==9&&op=="cabinet-preflight"){
      std::array<double,6> v{};for(int i=0;i<6;++i)v[i]=number(argv[3+i]);
      const auto r=i2p::furniture::preflight(count(argv[2],0,63),v);
      std::cout<<"{\"derived\":{";bool first=true;
      const auto field=[&](const char* key,const auto& value){
        if(value){if(!first)std::cout<<',';first=false;std::cout<<'"'<<key<<"\":"<<*value;}
      };
      field("internal_width_mm",r.inner);field("body_depth_mm",r.body);field("clear_opening_mm",r.clear);
      field("opening_count",r.opening_count);field("part_count",r.part_count);field("solid_volume_mm3",r.volume);
      std::cout<<"},\"conflicts\":[";first=true;
      for(const auto& code:r.conflicts){if(!first)std::cout<<',';first=false;std::cout<<'"'<<code<<'"';}
      std::cout<<"],\"solved\":"<<(r.solved?"true":"false")<<",\"geometry_failed\":"<<(r.geometry_failed?"true":"false")<<"}\n";return 0;
    }
    if(argc==5&&op=="planar-ratio"){std::cout<<"{\"value_mm\":"<<i2p::geometry::planar_ratio(number(argv[2]),number(argv[3]),number(argv[4]))<<"}\n";return 0;}
    if(argc==5&&op=="even-openings"){std::cout<<"{\"value_mm\":"<<i2p::openings(number(argv[2]),number(argv[3]),count(argv[4]))<<"}\n";return 0;}
    if(argc==5&&op=="centered-row"){const auto r=i2p::geometry::centered_row(number(argv[2]),number(argv[3]),count(argv[4],1,1000));std::cout<<"{\"positions_mm\":";array(r);std::cout<<"}\n";return 0;}
    if(argc==8&&op=="box-projections"){
      const auto r=i2p::geometry::box_projections({number(argv[2]),number(argv[3]),number(argv[4])},{number(argv[5]),number(argv[6]),number(argv[7])});
      const char* keys[]={"front","right","top"};std::cout<<'{';
      for(int i=0;i<3;++i){if(i)std::cout<<',';const auto& p=r[i];std::cout<<'"'<<keys[i]<<"\":{\"u_mm\":"<<p.u<<",\"v_mm\":"<<p.v<<",\"width_mm\":"<<p.width<<",\"height_mm\":"<<p.height<<'}';}
      std::cout<<"}\n";return 0;
    }
    if(argc==8&&op=="panel-blank"){
      const auto r=i2p::manufacturing::panel_blank(number(argv[2]),number(argv[3]),number(argv[4]),number(argv[5]),number(argv[6]),number(argv[7]));
      std::cout<<"{\"blank_u_mm\":"<<r.u<<",\"blank_v_mm\":"<<r.v<<"}\n";return 0;
    }
    if(argc==6&&op=="panel-metrics"){
      const auto r=i2p::manufacturing::panel_metrics(number(argv[2]),number(argv[3]),number(argv[4]),number(argv[5]));
      std::cout<<"{\"face_area_mm2\":"<<r.area<<",\"perimeter_mm\":"<<r.perimeter<<",\"volume_mm3\":"<<r.volume<<",\"mass_kg\":"<<r.mass<<"}\n";return 0;
    }
    if(argc==7&&op=="shelf-beam"){
      const auto r=i2p::structures::simply_supported(number(argv[2]),number(argv[3]),number(argv[4]),number(argv[5]),number(argv[6]));
      std::cout<<"{\"second_moment_mm4\":"<<r.second_moment<<",\"uniform_load_N_per_mm\":"<<r.uniform_load<<",\"max_deflection_mm\":"<<r.deflection<<",\"max_bending_stress_MPa\":"<<r.stress<<"}\n";return 0;
    }
    if(argc==8&&op=="vector3-metrics"){
      const auto r=i2p::geometry::vector_metrics({number(argv[2]),number(argv[3]),number(argv[4])},{number(argv[5]),number(argv[6]),number(argv[7])});
      std::cout<<"{\"dot_product\":"<<r.dot_product<<",\"norm_a\":"<<r.norm_a<<",\"norm_b\":"<<r.norm_b<<",\"distance\":"<<r.distance<<",\"cross_product\":";array(r.cross_product);std::cout<<"}\n";return 0;
    }
    if(op=="solve-dense"&&argc>=5){
      const int n=count(argv[2],1,16);
      if(argc!=3+n*n+n)throw std::invalid_argument("matrix/RHS size mismatch");
      std::vector<std::vector<double>> a(n,std::vector<double>(n));std::vector<double> b(n);
      int k=3;for(auto& row:a)for(double& x:row)x=number(argv[k++]);for(double& x:b)x=number(argv[k++]);
      const auto r=i2p::linear::solve_dense(a,b);std::cout<<"{\"solution\":";array(r.x);std::cout<<",\"relative_backward_error\":"<<r.relative_backward_error<<"}\n";return 0;
    }
    if(argc!=8||op!="open-cabinet")throw std::invalid_argument("unknown operation or invalid argument count");
    const auto r=i2p::cabinet({number(argv[2]),number(argv[3]),number(argv[4]),number(argv[5]),number(argv[6]),count(argv[7])});
    std::cout<<"{\"kernel_version\":\"0.5.0\",\"internal_width_mm\":"<<r.inner<<",\"body_depth_mm\":"<<r.body<<",\"clear_opening_mm\":"<<r.gap<<",\"solid_volume_mm3\":"<<r.volume<<",\"parts\":[";
    bool first=true;for(const auto& p:r.panels){if(!first)std::cout<<',';first=false;
      std::cout<<"{\"id\":\""<<p.id<<"\",\"origin_mm\":{\"x\":"<<p.x<<",\"y\":"<<p.y<<",\"z\":"<<p.z<<"},\"size_mm\":{\"x\":"<<p.sx<<",\"y\":"<<p.sy<<",\"z\":"<<p.sz<<"},\"volume_mm3\":"<<p.sx*p.sy*p.sz<<"}";}
    std::cout<<"]}\n";return 0;
  } catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 2;}
}
