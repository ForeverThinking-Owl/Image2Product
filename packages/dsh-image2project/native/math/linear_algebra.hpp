#pragma once
#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <vector>
namespace i2p::linear {
struct Solution {std::vector<double> x; double relative_backward_error;};
// Scaled partial pivoting for small dense systems. No general nonlinear solver.
// Reject small scaled pivots and excessive backward error; this is not a condition-number bound.
inline Solution solve_dense(const std::vector<std::vector<double>>& A,const std::vector<double>& b){
  const auto n=A.size();
  if(n<1||n>16||b.size()!=n)throw std::invalid_argument("expected square system of order 1..16");
  auto m=A;auto rhs=b;std::vector<double> s(n);
  for(std::size_t i=0;i<n;++i){
    if(m[i].size()!=n||!std::isfinite(rhs[i])||std::abs(rhs[i])>1e100)throw std::invalid_argument("invalid matrix row or RHS");
    for(double v:m[i]){
      if(!std::isfinite(v)||std::abs(v)>1e100)throw std::invalid_argument("invalid matrix coefficient");
      s[i]=std::max(s[i],std::abs(v));
    }
    if(s[i]==0)throw std::invalid_argument("singular system: zero row");
    // Row normalization avoids overflow in elimination for large-scale coefficients.
    for(auto& v:m[i])v/=s[i];
    rhs[i]/=s[i];
    if(!std::isfinite(rhs[i]))throw std::invalid_argument("RHS scaling overflow");
  }
  for(std::size_t k=0;k<n;++k){
    auto p=k;
    for(std::size_t i=k+1;i<n;++i)if(std::abs(m[i][k])>std::abs(m[p][k]))p=i;
    if(std::abs(m[p][k])<=1e-12)throw std::invalid_argument("singular or numerically unstable system");
    std::swap(m[k],m[p]);std::swap(rhs[k],rhs[p]);
    for(std::size_t i=k+1;i<n;++i){
      const auto factor=m[i][k]/m[k][k];
      m[i][k]=0;
      for(std::size_t j=k+1;j<n;++j)m[i][j]-=factor*m[k][j];
      rhs[i]-=factor*rhs[k];
    }
  }
  std::vector<double> x(n);
  for(std::size_t i=n;i-->0;){
    auto v=rhs[i];
    for(std::size_t j=i+1;j<n;++j)v-=m[i][j]*x[j];
    x[i]=v/m[i][i];
    if(!std::isfinite(x[i]))throw std::invalid_argument("nonfinite solution");
  }
  long double an=0,bn=0,xn=0,rn=0;
  for(double v:x)xn=std::max(xn,std::abs(static_cast<long double>(v)));
  for(std::size_t i=0;i<n;++i){
    long double sum=0,r=-static_cast<long double>(b[i]);
    for(std::size_t j=0;j<n;++j){sum+=std::abs(static_cast<long double>(A[i][j]));r+=static_cast<long double>(A[i][j])*x[j];}
    an=std::max(an,sum);bn=std::max(bn,std::abs(static_cast<long double>(b[i])));rn=std::max(rn,std::abs(r));
  }
  const long double denom=an*xn+bn;
  if(!std::isfinite(denom)||!std::isfinite(rn))throw std::invalid_argument("residual overflow");
  const double error=denom==0?0:static_cast<double>(rn/denom);
  if(!std::isfinite(error)||error>1e-10)throw std::invalid_argument("backward error exceeds limit");
  return {x,error};
}
}
