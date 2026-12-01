import { HomeScreen } from "../src/home-screen";

const startedAt = Date.now();

export default function Index() {
  return <HomeScreen startedAt={startedAt} now={Date.now} />;
}
