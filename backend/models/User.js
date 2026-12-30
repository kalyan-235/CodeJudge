const mongoose=require('mongoose');
module.exports=mongoose.model('User',new mongoose.Schema({name:{type:String,required:true},email:{type:String,unique:true,lowercase:true,required:true},password:{type:String,required:true,select:false},role:{type:String,enum:['admin','recruiter','candidate'],default:'candidate'},isActive:{type:Boolean,default:true}},{timestamps:true}));
