const mongoose=require('mongoose');
const schema=new mongoose.Schema({
  kind:{type:String,enum:['languages','categories'],required:true},
  key:{type:String,required:true,lowercase:true,trim:true},
  label:{type:String,required:true,trim:true},
  active:{type:Boolean,default:true}
},{timestamps:true});
schema.index({kind:1,key:1},{unique:true});
module.exports=mongoose.model('Catalog',schema);
