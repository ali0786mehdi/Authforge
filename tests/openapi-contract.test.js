const fs = require('node:fs');
const path = require('node:path');
const spec = require('../docs/openapi.json');
const docs = fs.readFileSync(path.join(__dirname,'../docs/API.md'),'utf8');
test('OpenAPI operations cover the documented API without duplicate IDs', () => {
  const expected = [...docs.matchAll(/^\| (GET|POST|PATCH|DELETE) (\/[^ |]+) \|/gm)]
    .map(([,method,route])=>method.toLowerCase()+' '+route.replace(/:([\w]+)/g,'{$1}')).sort();
  const actual = Object.entries(spec.paths).flatMap(([route,methods])=>Object.keys(methods).map(method=>method+' '+route)).sort();
  expect(expected).toHaveLength(24);
  expect(actual).toEqual(expected);
  const operations = Object.values(spec.paths).flatMap(Object.values);
  expect(new Set(operations.map(op=>op.operationId)).size).toBe(operations.length);
});
test('internal schema references and operation security schemes resolve', () => {
  function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (value.$ref) {
      expect(value.$ref).toMatch(/^#\/components\/schemas\//);
      expect(spec.components.schemas[value.$ref.split('/').pop()]).toBeDefined();
    }
    for (const child of Object.values(value)) walk(child);
  }
  walk(spec);
  for (const methods of Object.values(spec.paths)) {
    for (const operation of Object.values(methods)) {
      for (const requirement of operation.security) {
        for (const name of Object.keys(requirement)) expect(spec.components.securitySchemes[name]).toBeDefined();
      }
      expect(Object.keys(operation.responses).some(code=>/^2|^302$/.test(code))).toBe(true);
    }
  }
});
