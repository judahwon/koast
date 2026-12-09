#version 300 es
precision highp float;

#define PI radians(180.0)

#define MAX_VECTOR_SIZE 255
#define TILE_RESOLUTION_X 16
#define TILE_RESOLUTION_Y 16
#define STEPS 10

#define EXTENT_CONSTANT 140000.f
#define R_MAJOR 6378137.0
#define RAD PI / 180.0

#define CIRCLE(x)(sqrt(1.f - pow((x / (PI / 2.f) - 1.f), 2.f)))
#define ABS_OFFSET(t, i, q, T, I)(q * (-1.f * (t / T-i / I) + 1.f))

uniform vec2 u_resolution;
uniform vec3 u_transformX;
uniform vec3 u_transformY;
uniform vec4 u_extent;
uniform vec4 u_screenExtent;
uniform vec2 u_textureResolution;
uniform int u_time;
uniform float u_zoomLevel;
uniform bool u_isDebug;

uniform sampler2D u_vectorField;

out float v_id;
out float v_weight;
out float v_speed;
out float v_progress;
out float v_tx;

int numVertices;
int unitVertexID;
int triangleID;
int triangleVertexID;
int streamID;

float rand(vec2 co) {
  return fract(sin(dot(co, vec2(12.9898f, 78.233f))) * 43758.5453f);
}

float roundToFixed(float value, int decimalPlaces) {
  float scale = pow(10.0, float(decimalPlaces));
  return round(value * scale) / scale;
}

/* conversion methods */
vec2 to3857(vec2 EPSG4326Coords) {
  // a method that converts EPSG:4326 to EPSG:3857
  vec2 EPSG3857Coords = vec2(0.f);
  EPSG3857Coords.x = EPSG4326Coords.x * 20037508.34f / 180.f;
  EPSG3857Coords.y = log(tan((90.f + EPSG4326Coords.y) * PI / 360.f)) / (PI / 180.f);
  EPSG3857Coords.y = EPSG3857Coords.y * 20037508.34f / 180.f;
  return EPSG3857Coords;
}

vec2 to4326(vec2 EPSG3857Coords) {
  // a method that converts EPSG:3857 to EPSG:4326
  vec2 EPSG4326Coords = vec2(0.f);
  EPSG4326Coords.x = EPSG3857Coords.x * 180.f / 20037508.34f;
  EPSG4326Coords.y = EPSG3857Coords.y * 180.f / 20037508.34f;
  EPSG4326Coords.y = 180.f / PI * (2.f * atan(exp(EPSG4326Coords.y * PI / 180.f)) - PI / 2.f);
  return EPSG4326Coords;
}

vec2 adjustTexelRatio(vec2 texels) {
  vec4 extent3857 = u_extent;
  vec4 extent4326 = vec4(
    to4326(vec2(extent3857.xy)),
    to4326(vec2(extent3857.zw))
  );
  
  vec2 coord3857 = vec2(
    extent3857.x + texels.x * (extent3857.z - extent3857.x),
    extent3857.y + texels.y * (extent3857.w - extent3857.y)
  );
  vec2 coord4326 = to4326(coord3857);
  
  vec2 texels4326 = vec2(
    (coord4326.x - extent4326.x) / (extent4326.z - extent4326.x),
    (coord4326.y - extent4326.y) / (extent4326.w - extent4326.y)
  );
  
  return texels4326;
}

vec2 coordsToPixels(vec2 coords, vec3 transformX, vec3 transformY) {
  // a method that converts the position from coordinates to pixels
  vec2 transformed = vec2(0.f, 0.f);
  transformed.x = transformX.x * coords.x + transformX.y * coords.y + transformX.z;
  transformed.y = transformY.x * coords.x + transformY.y * coords.y + transformY.z;
  return transformed;
}

vec4 pixelsToClipSpace(vec2 pixels, vec2 resolution) {
  // a method that converts the position from pixels to clipspace
  vec2 zeroToOne = pixels / resolution; // convert the position from pixels to 0.0 to 1.0
  vec2 zeroToTwo = zeroToOne * 2.f; // convert from 0->1 to 0->2
  vec2 clipSpace = zeroToTwo - 1.f; // convert from 0->2 to -1->+1 (clipspace)
  return vec4(clipSpace * vec2(1, -1), 0, 1);
}

vec2 pixelsToTexels(vec2 pixels, vec2 textureResolution) {
  // convert the position from pixels to texels
  vec2 texels = vec2(0.f);
  texels.x = pixels.x / textureResolution.x;
  texels.y = pixels.y / textureResolution.y;
  return texels;
}

vec2 texelsToCoordinates(vec2 texels, vec4 extent) {
  // convert to coordinates using the extent, into the range of 1 to -1
  vec2 coords = vec2(0.f);
  coords.x = extent.x + texels.x * (extent.z - extent.x);
  coords.y = extent.y + texels.y * (extent.w - extent.y);
  return coords;
}

vec4 getOrthogonal(vec2 ori, vec2 vector, float weightMultiplier) {
  vec2 nextOri = vector / 50.f * weightMultiplier + ori;
  vec2 orthogonal1 = (vec2(-(nextOri - ori).y, (nextOri - ori).x) + ori);
  vec2 orthogonal2 = (vec2((nextOri - ori).y, -(nextOri - ori).x) + ori);
  return vec4(orthogonal1, orthogonal2);
}

vec4 readVectorField(vec2 position) {
  if (position.x < 0.f || position.y < 0.f || position.x > u_textureResolution.x || position.y > u_textureResolution.y) {
    return vec4(0.f);
  }
  vec2 texels = pixelsToTexels(position, u_textureResolution);
  vec4 vector = texture(u_vectorField, adjustTexelRatio(texels));
  return vector;
}

vec2 determinePositivity(vec2 ori) {
  vec2 isPositive = readVectorField(ori).zw;
  vec2 positivity;
  if (isPositive.x == 0.f) { positivity.x = -1.f; } else { positivity.x = 1.f; }
  if (isPositive.y == 0.f) { positivity.y = -1.f; } else { positivity.y = 1.f; }
  return positivity;
}

vec2 getPositivity(vec2 signedBits) {
  vec2 positivity;
  if (signedBits.x == 0.f) { positivity.x = -1.f; } else { positivity.x = 1.f; }
  if (signedBits.y == 0.f) { positivity.y = -1.f; } else { positivity.y = 1.f; }
  return positivity;
}

float angle(vec2 v1, vec2 v2) {
  // Normalize the vectors
  vec2 v1Normalized = normalize(v1);
  vec2 v2Normalized = normalize(v2);
  float dotProduct = dot(v1Normalized, v2Normalized);
  float angleRadians = acos(dotProduct);
  float angleDegrees = degrees(angleRadians);
  return angleDegrees;
}

vec4 editExtent(vec4 extent) {
  extent.x = max(extent.x - EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.), u_extent.x);
  extent.y = max(extent.y - EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.), u_extent.y);
  extent.z = min(extent.z + EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.), u_extent.z);
  extent.w = min(extent.w + EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.), u_extent.w);
  return extent;
}

vec2 centerOfExtent(vec4 extent) {
  return vec2(round((extent.x + extent.z) * 1000000.) / 1000000. / 2.f, round((extent.y + extent.w) * 1000000.) / 1000000.f / 2.f);
}

vec4 getRange() {
  vec4 extent = u_extent;
  vec4 screenExtent = editExtent(u_screenExtent);
  vec4 originalScreenExtent = u_screenExtent + vec4(
    -EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.),
    -EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.),
    EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.),
    EXTENT_CONSTANT / pow(clamp(u_zoomLevel, 7., 30.) / 7., 3.)
  );
  
  float xDiff = abs(extent.x - screenExtent.x) - (abs(screenExtent.z - originalScreenExtent.z) + abs(screenExtent.x - originalScreenExtent.x)) / 2.;
  float yDiff = abs(extent.y - screenExtent.y) - (abs(screenExtent.w - originalScreenExtent.w) + abs(screenExtent.y - originalScreenExtent.y)) / 2.;
  
  float screenWidth = abs(screenExtent.z - screenExtent.x) + (abs(screenExtent.z - originalScreenExtent.z) + abs(screenExtent.x - originalScreenExtent.x));
  float screenHeight = abs(screenExtent.w - screenExtent.y) + (abs(screenExtent.w - originalScreenExtent.w) + abs(screenExtent.y - originalScreenExtent.y));
  float extentWidth = abs(extent.z - extent.x);
  float extentHeight = abs(extent.w - extent.y);
  
  return vec4((xDiff) / extentWidth, (xDiff + screenWidth) / extentWidth, yDiff / extentHeight, (yDiff + screenHeight) / extentHeight);
}

float getWidth(int i, float time, vec2 oriVector) {
  vec3 timeComponents = vec3(0.f);
  timeComponents.x = sin(clamp(clamp((time * PI / 200.f) - (float(i) * 2.f * PI / 11.f), 0.f, PI), 0.f, 2.f * PI));
  timeComponents.y = !u_isDebug ? 4.95f : 1.f;
  timeComponents.z = CIRCLE(float(i) * PI / 10.f) * CIRCLE(time * PI / 500.f);
  
  vec3 zoomComponents = vec3(0.f);
  zoomComponents.x = 1.f / pow(clamp(u_zoomLevel, 7.f, 40.f), 4.f) * 800.f;
  zoomComponents.y = 1.f / pow(clamp(u_zoomLevel, 0.f, 7.f), 3.f);
  zoomComponents.z = pow(7.f, 3.f);
  
  float timeMultiplier = timeComponents.x * timeComponents.y * timeComponents.z;
  float speedMultiplier = 3.5f * sqrt(2.f / pow(length(oriVector), 1.25f) * 10.f);
  float zoomMultiplier = zoomComponents.x * zoomComponents.y * zoomComponents.z;
  
  return timeMultiplier * speedMultiplier * zoomMultiplier;
}

vec2 getProgress(vec2 oriVector) {
  float speedConstant1 = 0.15f;
  float speedConstant2 = !u_isDebug ? 3.5f : 1.5f;
  float exponentialSpeed = pow(clamp(length(oriVector), 0.0f, 0.25f) * 2.f, 2.f);
  float logarithmicSpeed = log(clamp(length(oriVector), 0.0f, 0.25f) * 2.f + 1.4f);
  float speedMultiplier = speedConstant1 + speedConstant2 * exponentialSpeed * logarithmicSpeed;
  
  float zoomMultiplier = clamp(0.25f / pow(u_zoomLevel, 3.f) * 350.f, 0.0f, 0.5f);
  
  return normalize(oriVector) * speedMultiplier * zoomMultiplier;
}

vec2 createStream() {
  vec2 thisPoint;
  vec2 ori = vec2(0.f);
  vec4 range = vec4(
    u_textureResolution.x * getRange().xy,
    u_textureResolution.y * getRange().zw
  );
  
  int time = (u_time + int(rand(vec2(float(streamID), 2.f)) * 1000.0f));
  
  float speedConstant = 1000.f;
  vec4 extent = u_extent;
  vec4 screenExtent = editExtent(u_screenExtent);
  vec2 extentCenter = centerOfExtent(extent);
  
  vec2 screenExtentCenter = centerOfExtent((screenExtent));
  vec2 centerOffset = (screenExtentCenter - extentCenter);
  vec2 centerOffsetInTexels = vec2(
    centerOffset.x / (extent.z - extent.x) * u_textureResolution.x,
    centerOffset.y / (extent.w - extent.y) * u_textureResolution.y
  );
  
  ori.x = rand(vec2(float(streamID), 0.f)) * float(range.y - range.x) + float(range.x);
  ori.y = rand(vec2(float(streamID), 1.f)) * float(range.w - range.z) + float(range.z);
  ori -= vec2(centerOffsetInTexels.x, centerOffsetInTexels.y);
  
  while (ori.x < float(range.x)) { ori.x += float(range.y - range.x); }
  while (ori.y < float(range.z)) { ori.y += float(range.w - range.z); }
  while (ori.x > float(range.y)) { ori.x -= float(range.y - range.x); }
  while (ori.y > float(range.w)) { ori.y -= float(range.w - range.z); }
  
  for (int i = 0; i <= STEPS; i++) {
    // vec2 positivity = determinePositivity(ori);
    // vec2 oriVector = readVectorField(ori).xy / float(MAX_VECTOR_SIZE) * positivity * speedConstant;
    
    vec4 vector = readVectorField(ori);
    vec2 oriVector = vector.xy / float(MAX_VECTOR_SIZE) * getPositivity(vector.zw) * speedConstant;
    
    vec2 nextOri = ori + getProgress(oriVector);
    // vec2 nextPositivity = determinePositivity(nextOri);
    // vec2 nextOriVector = readVectorField(nextOri).xy * nextPositivity;
    
    vec4 nextVector = readVectorField(nextOri);
    vec2 nextOriVector = nextVector.xy / float(MAX_VECTOR_SIZE) * getPositivity(nextVector.zw) * speedConstant;
    
    int oddIndex = i * 2 + 1;
    int evenIndex = i * 2;
    float rangedTime = float(time % 1000); // range from 0 to 999
    
    float width = getWidth(i, rangedTime, oriVector);
    
    float progressV = ABS_OFFSET(rangedTime, float(float(i) - 0.55f), 1.f, 400.f, 10.f);
    
    if (angle(oriVector * float(MAX_VECTOR_SIZE) / speedConstant , nextOriVector) > (30.)) {
      // nextOri = ori;
      progressV = 0.;
    }
    
    vec4 orthogonal = getOrthogonal(ori, oriVector, width);
    
    vec2 oddOrthogonal = orthogonal.xy;
    vec2 evenOrthogonal = orthogonal.zw;
    
    if ((triangleVertexID == oddIndex || triangleVertexID == evenIndex)) {
      v_speed = length(oriVector);
      v_progress = progressV;
      v_weight = float(triangleID) / float(5000);
      
      float streamStabilizer1 = sin(clamp(clamp((rangedTime * PI / 200.f) - (float(i) * 2.f * PI / 11.f), 0.f, PI), 0.f, 2.f * PI));
      float streamStabilizer2 = CIRCLE(float(i) * PI / 10.f) * CIRCLE(rangedTime * PI / 500.f);
      
      if (triangleVertexID == oddIndex) {
        thisPoint = oddOrthogonal;
        v_tx = 1.f * streamStabilizer1 * streamStabilizer2;
      } else {
        thisPoint = evenOrthogonal;
        v_tx = -1.f * streamStabilizer1 * streamStabilizer2;
      }
    }
    
    ori = nextOri;
  }
  
  return pixelsToTexels(thisPoint, u_textureResolution);
}

void main() {
  /* initialize global variables */
  numVertices = (STEPS + 1) * 6-6; // number of vertices in each stream
  unitVertexID = gl_VertexID%numVertices; // the vertex id in the stream, ranging from 0 to numVertices-1
  triangleID = unitVertexID / 3; // the triangle id in the stream
  triangleVertexID = unitVertexID / 3+unitVertexID%3; // the vertex id assigned to form the unit triangle in the stream
  streamID = gl_VertexID / numVertices; // the stream id
  
  gl_Position = vec4(
    pixelsToClipSpace(
      coordsToPixels(
        // transformCoords(
          texelsToCoordinates(createStream(), u_extent),
        // ),
        u_transformX,
        u_transformY
      ),
      u_resolution
    ).xy,
    0.f,
    1.f
  );
}
