<script setup lang="ts">
import { api } from "./api.ts";

const user = await api.get("/users");
async function save() {
  const saved = await api.post("/users", { json: {} }); // ✗ safefetch/must-handle
}
</script>

<template>
  <p v-if="user.ok">{{ user.data }}</p>
  <button @click="save">Save</button>
</template>
