import { useCallback, useEffect, useState } from "react";
import {
  COMPARISON_EVENT,
  COMPARISON_LIMIT,
  addComparisonUnit,
  clearComparison,
  readComparison,
  removeComparisonUnit,
  removeComparisonUnits,
} from "../utils/comparison.js";

export default function useComparison() {
  const [units, setUnits] = useState(() => readComparison());

  useEffect(() => {
    const sync = () => setUnits(readComparison());
    window.addEventListener(COMPARISON_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(COMPARISON_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const add = useCallback((unit) => {
    const result = addComparisonUnit(unit);
    setUnits(result.units);
    return result;
  }, []);

  const remove = useCallback((key) => {
    const next = removeComparisonUnit(key);
    setUnits(next);
    return next;
  }, []);

  const removeMany = useCallback((keys) => {
    const next = removeComparisonUnits(keys);
    setUnits(next);
    return next;
  }, []);

  const clear = useCallback(() => {
    clearComparison();
    setUnits([]);
  }, []);

  return {
    units,
    add,
    remove,
    removeMany,
    clear,
    count: units.length,
    limit: COMPARISON_LIMIT,
  };
}
