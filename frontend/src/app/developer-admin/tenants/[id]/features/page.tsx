import FeatureEditor from "./FeatureEditor";
export default async function FeaturesPage({params}:{params:Promise<{id:string}>}){const {id}=await params;return <FeatureEditor tenantId={id}/>}
