import {notFound} from "next/navigation";
import Review from "./Review";
export const dynamic="force-dynamic";
export const metadata={title:"Farm operations preview",robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<{view?:string|string[]}>}){
  if(process.env.VERCEL_ENV!=="preview") notFound();
  const {view}=await searchParams;
  return <Review view={typeof view==="string"?view:undefined}/>;
}
