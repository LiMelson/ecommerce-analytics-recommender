<script setup>
import ChartCanvas from './ChartCanvas.vue';
import { use } from 'echarts/core';
import { HeatmapChart } from 'echarts/charts';
import { VisualMapComponent } from 'echarts/components';

use([HeatmapChart, VisualMapComponent]);
</script>

<template><ChartCanvas /></template>
