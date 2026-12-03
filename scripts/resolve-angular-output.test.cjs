const test=require('node:test');
const assert=require('node:assert/strict');
const {resolveBuildOutput}=require('./resolve-angular-output.cjs');
const make=architect=>({projects:{app:{architect}}});
test('preserves webpack output paths',()=>assert.deepEqual(resolveBuildOutput(make({build:{builder:'@angular-builders/custom-webpack:browser',options:{outputPath:'dist/app'}}}),'app'),{project:'app',outputPath:'dist/app'}));
test('resolves application browser output',()=>assert.equal(resolveBuildOutput(make({build:{builder:'@angular/build:application',options:{outputPath:'dist/app'}}}),'app').outputPath,'dist/app/browser'));
test('resolves explicit browser subdirectory',()=>assert.equal(resolveBuildOutput(make({build:{builder:'@angular/build:application',options:{outputPath:{base:'dist/app',browser:'site'}}}}),'app').outputPath,'dist/app/site'));
test('resolves nested native target and configuration override',()=>assert.equal(resolveBuildOutput(make({build:{builder:'@angular-architects/native-federation:build',configurations:{hml:{target:'app:esbuild:hml'}}},esbuild:{builder:'@angular/build:application',options:{outputPath:'dist/default'},configurations:{hml:{outputPath:'dist/hml'}}}}),'app','hml').outputPath,'dist/hml/browser'));
test('rejects missing and cyclic targets',()=>{assert.throws(()=>resolveBuildOutput(make({build:{builder:'@angular-architects/native-federation:build',options:{target:'app:missing'}}}),'app'),/Unknown/);assert.throws(()=>resolveBuildOutput(make({build:{builder:'@angular-architects/native-federation:build',options:{target:'app:build'}}}),'app'),/Cyclic/)});
test('rejects unsafe paths and unknown configurations',()=>{for(const outputPath of ['../outside','/root','C:\\outside','.'])assert.throws(()=>resolveBuildOutput(make({build:{builder:'legacy',options:{outputPath}}}),'app'));assert.throws(()=>resolveBuildOutput(make({build:{builder:'legacy',options:{outputPath:'dist/app'}}}),'app','hml'),/Unknown/)});

test('resolves explicitly selected target',()=>assert.equal(resolveBuildOutput(make({'build-webpack':{builder:'legacy',options:{outputPath:'dist/legacy'}}}),'app',undefined,'build-webpack').outputPath,'dist/legacy'));
