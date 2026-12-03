'use strict';
const cp=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');const {releaseIamDesign}=require('./release-iam-design.cjs');
const aws=process.platform==='win32'?'aws.exe':'aws',dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-policy-review-'));
try{
 const p=releaseIamDesign({account:'123456789012',bucket:'vyracare-nf-pilot-123456abcdef',environment:'dev',uploaderWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/upload.yml@${'a'.repeat(40)}`,promoterWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/promote.yml@${'b'.repeat(40)}`});
 for(const role of ['uploader','promoter'])for(const part of ['permissions','trust']){
  const file=path.join(dir,role+'-'+part+'.json');fs.writeFileSync(file,JSON.stringify(p[role][part]));
  const args=['accessanalyzer','validate-policy','--policy-document',`file://${file.replace(/\\/g,'/')}`,'--policy-type',part==='trust'?'RESOURCE_POLICY':'IDENTITY_POLICY','--output','json'];if(part==='trust')args.push('--validate-policy-resource-type','AWS::IAM::AssumeRolePolicyDocument');
  const result=JSON.parse(cp.execFileSync(aws,args,{encoding:'utf8',stdio:'pipe'}));const findings=result.findings||[];
  console.log(JSON.stringify({role,part,findings:findings.map(f=>({type:f.findingType,code:f.issueCode}))}));
  if(findings.some(f=>['ERROR','SECURITY_WARNING'].includes(f.findingType)))process.exitCode=1;
 }
}finally{fs.rmSync(dir,{recursive:true,force:true})}
