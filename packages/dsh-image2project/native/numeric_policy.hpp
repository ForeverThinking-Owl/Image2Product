#pragma once
// Shared human-readable precision policy. Never quantize solver intermediates.
#include <cmath>
#include <iomanip>
#include <locale>
#include <sstream>
#include <stdexcept>
#include <string>
namespace i2p::numeric_policy {
inline constexpr int max_decimal_places=8;
// Rounded display approximations, NOT replacements for full-precision solver constants.
inline constexpr double pi_display=3.14159265;
inline constexpr double e_display=2.71828183;
inline constexpr double sqrt2_display=1.41421356;
inline constexpr double golden_ratio_display=1.61803399;
inline constexpr double mm3_to_m3=1e-9; // exact SI definition; floating representation
inline std::string trim_fraction(std::string s){
  if(s.find('.')!=std::string::npos){
    while(!s.empty()&&s.back()=='0')s.pop_back();
    if(!s.empty()&&s.back()=='.')s.pop_back();
  }
  return s;
}
inline std::string format_number(double value,int places=max_decimal_places){
  if(!std::isfinite(value)||places<0||places>max_decimal_places)throw std::invalid_argument("invalid display value or precision");
  if(value==0.0)return "0";
  std::ostringstream fixed;
  fixed.imbue(std::locale::classic());
  fixed<<std::fixed<<std::setprecision(places)<<value;
  const auto ordinary=fixed.str();
  const auto trimmed=trim_fraction(ordinary);
  if(std::abs(value)>=1e21||trimmed=="0"||trimmed=="-0"){
    std::ostringstream scientific;
    scientific.imbue(std::locale::classic());
    scientific<<std::scientific<<std::setprecision(places)<<value;
    const auto s=scientific.str();
    const auto p=s.find('e');
    return trim_fraction(s.substr(0,p))+"e"+std::to_string(std::stoi(s.substr(p+1)));
  }
  return trimmed;
}
}
