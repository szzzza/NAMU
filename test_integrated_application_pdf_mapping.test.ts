import { integratedApplicationMapping } from './src/config/pdfMappings/integratedApplicationMapping';

if (integratedApplicationMapping.templateKey !== 'integratedApplication') {
  throw new Error('Test failed');
}
if (integratedApplicationMapping.fields.length === 0) {
  throw new Error('Test failed');
}
console.log('All tests passed');
