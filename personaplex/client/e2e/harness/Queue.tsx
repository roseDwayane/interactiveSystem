/* Stands in for the home page and the voice connection: neither exists here. */
import { useEffect } from "react";
import { mount } from "./recorder";

export const Queue = () => {
  useEffect(() => mount("Queue"), []);
  return null;
};
