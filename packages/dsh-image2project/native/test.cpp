#include "kernel.hpp"
#include "numeric_policy.hpp"
#include "math/geometry.hpp"
#include "math/manufacturing.hpp"
#include "math/structures.hpp"
#include "math/linear_algebra.hpp"
#include "math/contacts.hpp"
#include "math/projective.hpp"
#include "math/cabinet_preflight.hpp"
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
  check(i2p::geometry::planar_ratio(800,1200,800)==1200);
  check(i2p::geometry::centered_row(100,20,3)==std::vector<double>({30,50,70}));
  const auto box=i2p::geometry::box_projections({1,2,3},{10,20,30});
  check(box[0].width==10&&box[0].height==30&&box[1].width==20);
  auto v=i2p::geometry::vector_metrics({1,0,0},{0,1,0});
  check(v.dot_product==0&&v.cross_product[2]==1&&v.norm_a==1);
  const auto blank=i2p::manufacturing::panel_blank(100,200,1,2,3,4);
  check(blank.u==97&&blank.v==193);
  check(std::abs(i2p::manufacturing::panel_metrics(100,200,18,700).mass-.252)<1e-12);
  auto beam=i2p::structures::simply_supported(600,300,18,100,2500);
  check(beam.deflection>0&&beam.stress>0);
  const auto sol=i2p::linear::solve_dense({{0,2},{1,3}},{4,7});
  check(std::abs(sol.x[0]-1)<1e-12&&std::abs(sol.x[1]-2)<1e-12&&sol.relative_backward_error<1e-12);
  bool singular=false;try{(void)i2p::linear::solve_dense({{1,2},{2,4}},{3,6});}catch(const std::invalid_argument&){singular=true;}check(singular);
  const auto contacts=i2p::geometry::face_contacts({{{0,0,0},{100,20,18}},{{0,0,18},{100,20,10}}});
  check(contacts.size()==1&&contacts[0].axis==2&&contacts[0].area==2000);
  bool overlap=false;try{(void)i2p::geometry::face_contacts({{{0,0,0},{100,20,18}},{{0,0,10},{100,20,10}}});}catch(const std::invalid_argument&){overlap=true;}check(overlap);
  const auto rect=i2p::projective::rectify(1000,1000,{{{100,100},{900,100},{900,900},{100,900}}},{{300,700}});
  check(std::abs(rect.uv[0][0]-.25)<1e-12&&std::abs(rect.uv[0][1]-.75)<1e-12);
  // Analytic perspective fixture: project known unit coordinates and recover
  // them without a vision library, raster detector, or measured-scale claim.
  const i2p::projective::Matrix H{800,100,100,50,700,100,.2,.1,1};
  const i2p::projective::Quad unit{{{0,0},{1,0},{1,1},{0,1}}};
  i2p::projective::Quad q{};
  for(int k=0;k<4;++k)q[k]=i2p::projective::project(H,unit[k]);
  std::vector<i2p::projective::Point> points,expected;
  for(int u=0;u<=10;++u)for(int v=0;v<=10;++v){
    expected.push_back({u/10.0,v/10.0});
    points.push_back(i2p::projective::project(H,expected.back()));
  }
  const auto perspective=i2p::projective::rectify(1000,1000,q,points);
  check(perspective.uv.size()==expected.size()&&perspective.corner_error_px<1e-8);
  for(std::size_t k=0;k<expected.size();++k){
    check(std::abs(perspective.uv[k][0]-expected[k][0])<1e-11);
    check(std::abs(perspective.uv[k][1]-expected[k][1])<1e-11);
  }
  bool outside=false;try{(void)i2p::projective::rectify(1000,1000,q,{{1000,0}});}catch(const std::invalid_argument&){outside=true;}check(outside);
  bool degenerate=false;try{(void)i2p::projective::rectify(1000,1000,{{{1,1},{3,3},{5,5},{6,6}}},{});}catch(const std::invalid_argument&){degenerate=true;}check(degenerate);
  auto partial=i2p::furniture::preflight(9,{800,0,0,18,0,0});
  check(partial.inner&&*partial.inner==764&&!partial.solved&&!partial.clear);
  auto solved=i2p::furniture::preflight(63,{800,1200,350,18,5,3});
  check(solved.solved&&*solved.part_count==8&&*solved.clear==277.5);
  check(i2p::furniture::preflight(63,{36,80,5,18,5,3}).conflicts.size()==3);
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
