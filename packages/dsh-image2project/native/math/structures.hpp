#pragma once
#include "../kernel.hpp"
namespace i2p::structures {
struct Beam{double second_moment,uniform_load,deflection,stress;};
inline Beam simply_supported(double L,double b,double t,double load,double E){
  mm(L);mm(b);mm(t);
  if(!std::isfinite(load)||load<0||!std::isfinite(E)||E<=0)throw std::invalid_argument("invalid explicit load or modulus");
  const double I=b*std::pow(t,3)/12,w=load/L;
  Beam r{I,w,5*w*std::pow(L,4)/(384*E*I),(w*std::pow(L,2)/8)*(t/2)/I};
  if(!std::isfinite(r.second_moment)||!std::isfinite(r.uniform_load)||!std::isfinite(r.deflection)||!std::isfinite(r.stress))throw std::invalid_argument("nonfinite beam result");
  return r;
}
}
