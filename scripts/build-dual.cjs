'use strict';
// CI-only preparation: build both formats from a clean, exact checkout, without deploying.
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const {resolveBuildOutput}=require('./resolve-angular-output.cjs');
const {packageArtifacts}=require('./package-dual.cjs');

function run(command,args,options={}) {
  return cp.execFileSync(command,args,{encoding:'utf8',stdio:options.capture?'pipe':'inherit'});
}

function main() {
  const [project,environment,commit,output]=process.argv.slice(2);
  if (!project || !['dev','hml','production'].includes(environment) || !/^[a-f0-9]{40}$/i.test(commit||'') || !output) {
    throw new Error('Usage: build-dual.cjs PROJECT ENVIRONMENT COMMIT OUTPUT');
  }
  const git=process.platform==='win32'?'git.exe':'git';
  const verify=()=>{
    const head=run(git,['rev-parse','HEAD'],{capture:true}).trim();
    if (head!==commit) throw new Error('Checkout does not match requested commit');
    run(git,['diff','--quiet','--exit-code','--','.',':(exclude).npmrc']);
    run(git,['diff','--cached','--quiet','--exit-code','--','.',':(exclude).npmrc']);
    const untracked=run(git,['ls-files','--others','--exclude-standard','--','.',':(exclude).infra-pipes-angular',':(exclude).npmrc'],{capture:true}).trim();
    if (untracked) throw new Error('Untracked source files are present');
  };
  verify();

  const workspace=JSON.parse(fs.readFileSync('angular.json','utf8'));
  const projectConfig=workspace.projects?.[project];
  const architect=projectConfig?.architect ?? projectConfig?.targets;
  const legacy=resolveBuildOutput(workspace,project,environment,'build').outputPath;
  const native=resolveBuildOutput(workspace,project,environment,'build-native').outputPath;
  const application=architect?.['native-esbuild'] ?? architect?.nativeEsbuild;
  const browser=application?.options?.browser;
  const buildNative=architect?.['build-native'];
  if (architect?.build?.builder !== '@angular-builders/custom-webpack:browser' ||
      buildNative?.builder !== '@angular-architects/native-federation:build' ||
      application?.builder !== '@angular/build:application' ||
      browser !== 'src/main.native.ts' || path.basename(native)!=='browser') {
    throw new Error('Unsupported current dual build configuration');
  }

  const target=path.resolve(output);
  // The application builder clears its base output directory, not just browser/.
  const paths=[legacy,path.dirname(native),output].map(p=>path.resolve(p));
  for(let i=0;i<paths.length;i++) for(let j=i+1;j<paths.length;j++) {
    if(paths[i]===paths[j] || paths[i].startsWith(paths[j]+path.sep) || paths[j].startsWith(paths[i]+path.sep)) {
      throw new Error('Build and package paths must be separate');
    }
  }
  if(fs.existsSync(target)) throw new Error('Package output already exists');
  const cli=path.resolve('node_modules/@angular/cli/bin/ng.js');
  run(process.execPath,[cli,'run',`${project}:build:${environment}`]);
  run(process.execPath,[cli,'run',`${project}:build-native:${environment}`]);
  verify();
  packageArtifacts({legacy,native,output,commit,environment});
  console.log(`Dual package ready: ${output}`);
}

try {main()} catch(error) {console.error(error.message);process.exitCode=1;}
