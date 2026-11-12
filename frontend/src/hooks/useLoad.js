import { useCallback, useEffect, useState } from "react";

function useLoad(load, deps = []) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const reload = useCallback(async () => {
    setState((old) => ({ ...old, loading: true, error: "" }));
    try {
      const data = await load();
      setState({ data, error: "", loading: false });
    } catch (error) {
      setState({ data: null, error: error.message, loading: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

export default useLoad;
