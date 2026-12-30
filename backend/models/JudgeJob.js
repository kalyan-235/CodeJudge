const mongoose=require('mongoose');
const schema=new mongoose.Schema({
  attempt:{type:mongoose.Schema.Types.ObjectId,ref:'AssessmentAttempt',required:true},
  candidate:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  answerIndex:{type:Number,required:true},kind:{type:String,enum:['test','final'],required:true},
  language:{type:String,required:true},sourceCode:{type:String,required:true},
  cases:[new mongoose.Schema({input:String,expectedOutput:String},{_id:false})],
  status:{type:String,enum:['queued','running','completed','error'],default:'queued'},
  passedTests:Number,totalTests:Number,caseResults:[{type:String,enum:['passed','wrong_answer','runtime_error','compile_error']}],message:String,startedAt:Date
},{timestamps:true});
schema.index({attempt:1,answerIndex:1,kind:1},{unique:true,partialFilterExpression:{kind:'final'}});
schema.index({attempt:1,kind:1},{unique:true,partialFilterExpression:{kind:'test',status:{$in:['queued','running']}}});
module.exports=mongoose.model('JudgeJob',schema);
