const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const wb = XLSX.readFile(path.join(__dirname, 'Copy of Pivot Table-Global Circular Economy Market.xlsx'));
const ws = wb.Sheets['Master Sheet'];
const raw = XLSX.utils.sheet_to_json(ws, { header: 1 });

// Header is at row index 5
const header = raw[5];
const years = header.slice(4).map(String);

console.log('Years:', years);

// Define the geography hierarchy explicitly based on Excel structure
const regionToCountries = {
  'North America': ['U.S.', 'Canada'],
  'Europe': ['U.K.', 'Germany', 'Italy', 'France', 'Spain', 'Russia', 'Rest of Europe'],
  'Asia Pacific': ['China', 'India', 'Japan', 'South Korea', 'ASEAN', 'Australia', 'Rest of Asia Pacific'],
  'Latin America': ['Brazil', 'Argentina', 'Mexico', 'Rest of Latin America'],
  'Middle East': ['GCC', 'Israel', 'Rest of Middle East'],
  'Africa': ['North Africa', 'Central Africa', 'South Africa']
};
const regions = Object.keys(regionToCountries);
const allCountries = Object.values(regionToCountries).flat();

// Find which region a geography belongs to
function findParentRegion(geo) {
  for (const [region, countries] of Object.entries(regionToCountries)) {
    if (countries.includes(geo)) return region;
  }
  return null;
}

const result = {};
const segAnalysis = {};

// Collect By Region and By Country data separately for building hierarchical "By Region"
const byRegionData = {}; // region -> { year: value }
const byCountryData = {}; // region -> country -> { year: value }

let skipped = 0;
let processed = 0;

for (let i = 6; i < raw.length; i++) {
  const row = raw[i];
  if (!row || !row[0] || !row[1]) continue;

  const geography = String(row[0]).trim();
  const segmentType = String(row[1]).trim();
  const parent = String(row[2]).trim();
  const child = String(row[3]).trim();

  // Skip header-like rows
  if (geography === 'Region' || segmentType === 'Segment' || segmentType === 'Value') continue;

  // Build year data
  const yearData = {};
  let hasData = false;
  for (let j = 0; j < years.length; j++) {
    const val = row[4 + j];
    if (val !== undefined && val !== null && val !== '') {
      yearData[years[j]] = Number(val);
      hasData = true;
    }
  }

  if (!hasData) {
    skipped++;
    continue;
  }

  // Handle "By Region" - store for hierarchical structure under Global only
  if (segmentType === 'By Region') {
    // These are Global > By Region > RegionName > RegionName rows
    byRegionData[parent] = yearData;
    processed++;
    continue;
  }

  // Handle "By Country" - store for hierarchical structure under Global's "By Region"
  if (segmentType === 'By Country') {
    // These are Region > By Country > CountryName > CountryName rows
    // geography = region name (e.g., "North America")
    if (!byCountryData[geography]) byCountryData[geography] = {};
    byCountryData[geography][parent] = yearData;
    processed++;
    continue;
  }

  // Regular segment data - only store for the geography it belongs to
  if (!result[geography]) result[geography] = {};
  if (!result[geography][segmentType]) result[geography][segmentType] = {};
  if (!result[geography][segmentType][parent]) result[geography][segmentType][parent] = {};
  result[geography][segmentType][parent][child] = yearData;

  processed++;
}

// Build hierarchical "By Region" under Global only
// Structure: Global > By Region > Region > Country > yearData
// Region level also gets its own data (as region name key)
result['Global'] = result['Global'] || {};
result['Global']['By Region'] = {};

for (const region of regions) {
  result['Global']['By Region'][region] = {};

  // Add the region's own total as a self-named entry
  if (byRegionData[region]) {
    result['Global']['By Region'][region][region] = byRegionData[region];
  }

  // Add countries under the region
  const countries = regionToCountries[region] || [];
  for (const country of countries) {
    if (byCountryData[region] && byCountryData[region][country]) {
      result['Global']['By Region'][region][country] = byCountryData[region][country];
    }
  }
}

// Build segmentation_analysis.json with proper hierarchy
// Only use "Global" as the top-level key for segmentation structure
// This drives the geography selector hierarchy
segAnalysis['Global'] = {};

// Add all segment types from Global
for (const segType of Object.keys(result['Global'])) {
  if (segType === 'By Region') {
    // Build hierarchical By Region for segmentation analysis
    segAnalysis['Global']['By Region'] = {};
    for (const region of regions) {
      segAnalysis['Global']['By Region'][region] = {};
      const countries = regionToCountries[region] || [];
      for (const country of countries) {
        segAnalysis['Global']['By Region'][region][country] = {};
      }
    }
  } else {
    segAnalysis['Global'][segType] = {};
    const segData = result['Global'][segType];
    for (const parent of Object.keys(segData)) {
      segAnalysis['Global'][segType][parent] = {};
      for (const child of Object.keys(segData[parent])) {
        segAnalysis['Global'][segType][parent][child] = {};
      }
    }
  }
}

console.log(`Processed: ${processed}, Skipped: ${skipped}`);

// Verify Global totals
if (result['Global'] && result['Global']['By Circular Strategy Type']) {
  let total2021 = 0;
  let total2026 = 0;
  const strat = result['Global']['By Circular Strategy Type'];
  for (const parent of Object.keys(strat)) {
    for (const child of Object.keys(strat[parent])) {
      total2021 += strat[parent][child]['2021'] || 0;
      total2026 += strat[parent][child]['2026'] || 0;
    }
  }
  console.log(`Global By Circular Strategy Type - 2021 total: ${total2021.toFixed(2)}, 2026 total: ${total2026.toFixed(2)}`);
}

// Verify By Region
const byRegion = result['Global']['By Region'];
console.log('\nBy Region structure:');
for (const region of Object.keys(byRegion)) {
  console.log(`  ${region}:`, Object.keys(byRegion[region]), '2021:', byRegion[region][region]?.['2021']?.toFixed(2));
}

// Verify North America 2021
console.log(`\nNorth America 2021: ${byRegionData['North America']?.['2021']?.toFixed(2)} (expected ~374)`);

// Count geographies
console.log(`\nTop-level geographies in value.json: ${Object.keys(result).length}`, Object.keys(result));

// Segmentation analysis structure
console.log(`\nSegmentation analysis keys:`, Object.keys(segAnalysis));
console.log(`Global segment types:`, Object.keys(segAnalysis['Global']));
console.log(`By Region regions:`, Object.keys(segAnalysis['Global']['By Region']));
for (const region of Object.keys(segAnalysis['Global']['By Region'])) {
  console.log(`  ${region} countries:`, Object.keys(segAnalysis['Global']['By Region'][region]));
}

// Write files
const valueJsonPath = path.join(__dirname, 'public', 'data', 'value.json');
fs.writeFileSync(valueJsonPath, JSON.stringify(result, null, 2));
console.log(`\nWritten value.json (${(fs.statSync(valueJsonPath).size / 1024 / 1024).toFixed(2)} MB)`);

const segPath = path.join(__dirname, 'public', 'data', 'segmentation_analysis.json');
fs.writeFileSync(segPath, JSON.stringify(segAnalysis, null, 2));
console.log(`Written segmentation_analysis.json (${(fs.statSync(segPath).size / 1024).toFixed(2)} KB)`);
