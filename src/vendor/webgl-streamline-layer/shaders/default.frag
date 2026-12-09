#version 300 es
precision mediump float;

uniform bool u_isColor;
uniform bool u_isDebug;
uniform vec3 u_color;

in float v_speed;
in float v_progress;
in float v_tx;

out vec4 fragColor;

float polynomial(float x, float a, float b) {
  // a function of a degree a + 1
  // it's form is x^a * (b - x)
  // which can be expanded to b * x^a - x^(a + 1)
  // checkout below link for the shape of the function
  // https://www.wolframalpha.com/input?i=%28x%5E10%29*%281.1-x%29
  
  return pow(x, a) * (b - x);
}

float parabolic(float x, float y) {
  // a parabolic function of x and y
  // it's form is x^2 + y^2
  
  return pow(x, 2.0f) + pow(y, 2.0f);
}

vec4 debugColor() {
  float color = 0.5f * v_speed + 0.75f;
  
  return vec4(color, color, color, 0.8f);
}

vec4 getColor() {
  float centerEffect = parabolic(1.9f * abs(v_tx), 1.05f * v_progress);
  float headBorderEffect = 45.0f * polynomial(centerEffect, 10.0f, 0.35f);
  float mixedEffect = 0.95f * (1.0f - abs(v_tx)) + 0.05f * headBorderEffect;
  
  vec3 color = vec3(v_speed * 7.f, v_speed * 5.f, v_speed * 3.f);
  color = clamp(color, 0.75f, 10.0f) * vec3(mixedEffect);
  
  float alpha = 52.0f * polynomial(v_progress, 11.0f, 1.1f);
  alpha = clamp(alpha, 0.0f, 0.9f);
  alpha = 0.25f * log((alpha / (1.0f - alpha))) + 0.75f;
  
  // make a sharper alpha effect to cut off the edges
  float hardAlpha = alpha * polynomial(mixedEffect, 10.0f, 15.0f) - 1.0f;
  
  float mixedAlpha = alpha * mixedEffect;
  
  float finalAlpha = (pow(abs(v_progress) * 0.7, 2.0) * 1.3 * pow(1.0 - abs(v_tx), 10.0))
  + 0.55
  + pow(v_progress, 15.0) * 4200.2 * pow(abs(v_tx) + v_progress * 0.21, 5.0)
  - pow(1.0 - v_progress, 8.0) * 2005.5;
  
  if (hardAlpha < 0.1f) {
    gl_FragDepth = 10000.f;
    finalAlpha = 0.0f;
  }
  if (v_progress > 0.975f) {
    gl_FragDepth = 100.f;
    finalAlpha = 0.0f;
  }
  if (mixedAlpha < 0.1f) {
    gl_FragDepth = 100.f;
    finalAlpha = 0.0f;
  }
  
  if (u_isColor) {
    return vec4(color, finalAlpha);
  }
  return vec4(u_color, finalAlpha);
}

vec4 testColor() {
  float finalAlpha = 0.8;
  float progressComp = (1.05 - pow((v_progress + 0.15), 10.0));
  
  // if (v_progress > 0.96f) {
    //   finalAlpha = 0.0;
  // } else if (v_progress > 0.95f) {
    //   finalAlpha = ((1.0 - v_progress) * 10.0 + abs(v_tx)) * 0.1f;
  // }
  finalAlpha += pow((1.0 - abs(v_tx)), 8.0) * pow(abs(v_progress), 4.0) * 0.8;
  finalAlpha += polynomial((progressComp - abs(v_tx)), 10.0, 0.1) * 1.1;
  if (v_progress < 0.3f) {
    finalAlpha = 0.0;
  }
  // if (abs(v_tx) > progressComp) {
    //   finalAlpha = 0.0;
  // }
  // if (abs(v_tx) <= progressComp && abs(v_tx) > progressComp - 0.1) {
    //   finalAlpha = 1.0;
  // }
  // if (abs(v_tx) > log(abs(0.4 - v_progress) * 10.0) * 30.5) {
    //   finalAlpha = 0.0;
  // }
  return vec4(1.0f, 1.0f, 1.0f, finalAlpha);
}

void main() {
  if (u_isDebug) {
    fragColor = testColor();
    return;
  }
  fragColor = getColor();
}