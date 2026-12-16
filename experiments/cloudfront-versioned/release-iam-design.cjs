'use strict';
// Design-only IAM policies. No AWS resources or credentials are created.
const environments={dev:{ref:'refs/heads/develop',githubEnvironment:'dev'},hml:{githubEnvironment:'hml'},production:{ref:'refs/heads/main',githubEnvironment:'production'}};
const {isPilotBucket}=require('./pilot-target.cjs');
function releaseIamDesign({account,bucket,environment,uploaderWorkflow,promoterWorkflow,releaseRef}){
 if(!/^\d{12}$/.test(account||'') || !Object.hasOwn(environments,environment) || !isPilotBucket(bucket,environment))throw Error('Invalid pilot account, bucket or environment');
 const pattern=/^vyracare\/vyracare-infra-pipes-angular\/\.github\/workflows\/[a-z0-9-]+\.yml@[a-f0-9]{40}$/;
 if(!pattern.test(uploaderWorkflow||'') || !pattern.test(promoterWorkflow||'') || uploaderWorkflow===promoterWorkflow)throw Error('Two distinct pinned reusable workflows are required');
 if(environment==='hml'){if(typeof releaseRef!=='string'||!/^refs\/heads\/release\/v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$/.test(releaseRef))throw Error('An exact versioned release ref is required for hml')}else if(releaseRef!==undefined)throw Error('Release ref is only valid for hml');
 const config=environments[environment],ref=environment==='hml'?releaseRef:config.ref;
 // Immutable subject segment observed from the Dashboard OIDC token.
 const immutableRepo='vyracare@232079025/vyracare-app-dashboard-mfe@1455344612';
 const arn=`arn:aws:s3:::${bucket}`;
 const trust=workflow=>({Version:'2012-10-17',Statement:[{Effect:'Allow',Principal:{Federated:`arn:aws:iam::${account}:oidc-provider/token.actions.githubusercontent.com`},Action:'sts:AssumeRoleWithWebIdentity',Condition:{StringEquals:{'token.actions.githubusercontent.com:aud':'sts.amazonaws.com','token.actions.githubusercontent.com:sub':`repo:${immutableRepo}:environment:${config.githubEnvironment}`,'token.actions.githubusercontent.com:ref':ref,'token.actions.githubusercontent.com:job_workflow_ref':workflow}}}]});
 const uploader={Version:'2012-10-17',Statement:[
  {Sid:'ReadBucketLifecycle',Effect:'Allow',Action:'s3:GetLifecycleConfiguration',Resource:arn},
  {Sid:'ReadReleaseObjects',Effect:'Allow',Action:'s3:GetObject',Resource:`${arn}/releases/${environment}/*`},
  {Sid:'CreateReleaseObjects',Effect:'Allow',Action:'s3:PutObject',Resource:`${arn}/releases/${environment}/*`,Condition:{StringEquals:{'s3:if-none-match':'*'}}}
 ]};
 const pointer=`${arn}/pointers/${environment}/current.json`;
 const promoter={Version:'2012-10-17',Statement:[
  {Sid:'ReadBucketLifecycle',Effect:'Allow',Action:'s3:GetLifecycleConfiguration',Resource:arn},
  {Sid:'ReadPointer',Effect:'Allow',Action:'s3:GetObject',Resource:pointer},
  {Sid:'CreatePointer',Effect:'Allow',Action:'s3:PutObject',Resource:pointer,Condition:{StringEquals:{'s3:if-none-match':'*'}}},
  {Sid:'UpdatePointerConditionally',Effect:'Allow',Action:'s3:PutObject',Resource:pointer,Condition:{Null:{'s3:if-match':'false'}}}
 ]};
 return {uploader:{trust:trust(uploaderWorkflow),permissions:uploader},promoter:{trust:trust(promoterWorkflow),permissions:promoter}};
}
module.exports={releaseIamDesign};
