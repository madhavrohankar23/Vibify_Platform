import { Navigate, useSearchParams } from "react-router-dom";

// Mount the feed before the welcome reveal so it can load underneath it.
const Welcome = () => {
  const [params] = useSearchParams();
  return <Navigate to="/" replace state={{ welcome: params.get("new") === "true" ? "new" : "returning" }} />;
};

export default Welcome;
