module.exports=answer=>{
  const examples=answer.examples?.length?answer.examples:answer.sampleInput||answer.sampleOutput?[{input:answer.sampleInput||'',expectedOutput:answer.sampleOutput||''}]:[];
  return [...examples,...answer.testCases];
};
