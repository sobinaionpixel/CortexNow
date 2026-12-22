import FeatureEditor from "./FeatureEditor";
export const instant = false;
export default async function FeaturesPage({params}:{params:Promise<{id:string}>}){const {id}=await params;return <FeatureEditor tenantId={id}/>}
