/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['mongodb'],
  webpack(config, { isServer }) {
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias || {}),
      '.js': ['.ts', '.tsx', '.js', '.jsx']
    };
    if (isServer) {
      config.externals = config.externals || [];
      config.externals.push({
        'node:sqlite': 'commonjs node:sqlite'
      });
    }
    return config;
  }
};

export default nextConfig;
