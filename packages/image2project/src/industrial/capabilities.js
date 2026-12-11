// The Python connector registry owns capability filtering and metadata.
import {runConnector} from './python-domain.js';
export const listIndustrialCapabilities=(args={},options={})=>runConnector('capabilities',args,options);
