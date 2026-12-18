import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    hardware: {
      torch_available: false,
      cuda_available: false,
      device: 'cpu (vercel-serverless)',
      gpu_name: null,
      vram_gb: 0,
      low_vram_6gb_optimization: false,
      recommended_dtype: 'float32',
      free_disk_gb: 0.5,
    },
    models: [
      {
        id: 'vercel_voxel_3d',
        name: '3D Voxel Connected-Component + Morphometric Classifier',
        modality: '3D LiDAR Point Cloud',
        status: 'ready',
        loaded: true,
        vram_required_gb: 0,
        disk_required_gb: 0,
        device: 'serverless/browser',
        notes: 'Active on Vercel without GPU.',
        install_hint: 'Built-in',
      },
      {
        id: 'owlvit_open_vocab',
        name: 'OWL-ViT / Grounding DINO / YOLO-World / SAM 2',
        modality: '2D Open-Vocabulary Vision + Segmentation',
        status: 'requires_python_backend',
        loaded: false,
        vram_required_gb: 1.8,
        disk_required_gb: 0.7,
        device: 'cuda:0 / cpu',
        notes: 'Run the Python backend locally or on Render/GPU host for neural 2D open-vocabulary & SAM 2 masks.',
        install_hint: 'pip install transformers ultralytics sam2',
      },
    ],
    policy: 'Large neural weights run on the Python GPU/CPU backend and are never auto-downloaded on serverless.',
  });
}
