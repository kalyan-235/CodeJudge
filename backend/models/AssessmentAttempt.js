const mongoose=require('mongoose');

const answerSchema=new mongoose.Schema({
  challenge:{type:mongoose.Schema.Types.ObjectId,ref:'Challenge',required:true},
  title:String,description:String,difficulty:String,examples:[new mongoose.Schema({input:String,expectedOutput:String},{_id:false})],sampleInput:String,sampleOutput:String,
  languages:[String],
  testCases:[new mongoose.Schema({input:String,expectedOutput:String},{_id:false})],
  language:String,sourceCode:{type:String,default:''},revision:{type:Number,default:0},submitted:{type:Boolean,default:false}
},{_id:false});

const schema=new mongoose.Schema({
  assessment:{type:mongoose.Schema.Types.ObjectId,ref:'Assessment',required:true},
  candidate:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  title:String,startedAt:{type:Date,required:true},endsAt:{type:Date,required:true},
  status:{type:String,enum:['in_progress','completed'],default:'in_progress'},
  finalizationScheduled:{type:Boolean,default:false},
  currentIndex:{type:Number,default:0},answers:[answerSchema]
},{timestamps:true});
schema.index({assessment:1,candidate:1},{unique:true});
module.exports=mongoose.model('AssessmentAttempt',schema);
